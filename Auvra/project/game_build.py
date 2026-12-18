"""Build a standalone game folder from one project revision.

``build_game`` is a pure filesystem operation: the caller supplies the domain
documents and an asset reader, and nothing here touches the host, the UI, or
the project repository.  The output layout is the game pack described by
``fbx-viewer (1)/runtime/types.ts`` (``GamePackManifest``) next to a verified
copy of the prebuilt player template, plus an ``auvra-build.json`` marker that
identifies the folder as something a later build may safely replace.

Desktop targets add the prebuilt player (``player-desktop``) for that OS.  The
web files sit where the player serves them from: beside ``<Game Name>.exe`` on
Windows, in a ``game`` folder beside the executable on Linux, and in
``<Game Name>.app/Contents/Resources/game`` on macOS.
"""
from __future__ import annotations

import copy
from contextlib import closing, contextmanager
import hashlib
import json
import math
import os
import plistlib
import re
import shutil
import stat
import tempfile
import uuid
from dataclasses import dataclass
from glob import escape as glob_escape
from pathlib import Path
from typing import Any, BinaryIO, Callable, Iterator, Literal, Mapping, Sequence

from ..net.relay import MAX_PEERS_PER_ROOM
from .schemas import DOMAIN_NAMES, SCHEMA_VERSION
from .serialization import canonical_json

TEMPLATE_MANIFEST = "player-template.json"
# The player template ships the web player's npm notices under this name; the
# release package stages each desktop player's Rust crate notices beside its
# binary under the same name (release/notices.py).
NOTICES_FILE = "THIRD_PARTY_NOTICES.txt"
README_FILE = "README.txt"
BUILD_MARKER = "auvra-build.json"
BUILD_KIND = "auvra-game-build"
BUILD_SCHEMA = 1
GAME_PACK_FORMAT = "auvra.game"
GAME_PACK_SCHEMA = 1
GAME_SETTINGS_DOCUMENT_ID = "game-settings"
EDITOR_STATE_DOCUMENT_ID = "editor-state"
BUILD_TARGETS = ("web", "windows", "linux", "macos")
DESKTOP_TARGETS = ("windows", "linux", "macos")
TARGET_LABELS = {"web": "Web", "windows": "Windows", "linux": "Linux", "macos": "macOS"}
# Desktop player binaries in a packaged editor, relative to its game-player folder.
PACKAGED_PLAYER_BINARIES = {
    "windows": "auvra-player.exe",
    "linux": "linux-x64/auvra-player",
    "macos": "macos/auvra-player",
}
# Recorded in the marker for Linux and macOS executables, so a build staged on
# Windows (where the file system has no executable bit) can be zipped with it.
EXECUTABLE_MODE = 0o755
MACOS_MINIMUM_SYSTEM_VERSION = "11.0"
ERROR_CODES = frozenset({"invalid_request", "invalid_project", "locking", "unsupported_capability"})

# Mirrors DEFAULT_GAME_SETTINGS in fbx-viewer (1)/runtime/types.ts.
DEFAULT_GAME_SETTINGS: dict[str, Any] = {
    "schema": 1,
    "name": "Untitled Game",
    "startupLevelId": None,
    "playerBlueprintId": None,
    "window": {"fullscreen": False},
    "quality": {"shadows": True, "postProcessing": True, "maxDpr": 2, "fov": 60, "meshLod": True, "occlusionCulling": True, "textureCompression": True, "antiAliasing": "temporal", "renderScale": 1, "loadLevelsOnDemand": True, "assetMemoryMb": 2048, "renderer": "auto", "shadowPages": False, "textureGraphCooking": "capable"},
    "input": {"mouseSensitivity": 0.002, "invertY": False},
    "audio": {"masterVolume": 1},
    "network": {"enabled": False, "serverUrl": "ws://127.0.0.1:7777", "room": "main", "maxPlayers": 8},
    "navigation": {"agentRadius": 0.4, "agentHeight": 1.8, "maxSlopeDegrees": 40, "maxStepHeight": 0.35},
}
_NESTED_SETTINGS = ("window", "quality", "input", "audio", "network", "navigation")

# A multiplayer build talks to its relay: the player CSP's connect-src gains that one origin, and the
# relay script ships beside the game.
_PLAYER_CONNECT_SRC = "connect-src 'self' blob:"
_RELAY_URL = re.compile(r"^(wss?)://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::(\d{1,5}))?(?:/[^\s;'\"]*)?$")
RELAY_SCRIPT = Path(__file__).resolve().parent.parent / "net" / "relay.py"
_RELAY_LIMIT_PLACEHOLDER = b"BUNDLED_MAX_PLAYERS: int | None = None"
_RELAY_README = """Multiplayer relay for {name}

Players of this game meet in rooms on a relay server. Generate a private operator credential with
python -c "import secrets; print(secrets.token_urlsafe(32))" and set AUVRA_RELAY_HOST_TOKEN in the
relay process environment. Do not add it to the game pack or share it with ordinary players.

    python relay.py --port {port}

The shipped relay enforces this game's maximum of {max_players} players per room (including the host).
The limit is embedded in relay.py; it is not supplied by a connecting player. The optional
--max-players argument can lower it, but cannot increase it. For a separately installed generic
relay, the operator must configure --max-players {max_players}. Rebuild and redeploy the bundled
relay to change the authored limit.

The host enters this credential using Host credentials in the game's multiplayer badge. Guests
can join once that host has opened the room. When the host disconnects, the room closes instead
of promoting a guest. Use --insecure-local only for explicit loopback testing.

It needs Python 3.12 or newer and nothing else. The game connects to {url}; change Multiplayer >
Server address in Game Settings and rebuild to point it somewhere else. The relay binds loopback
by default. For internet players, put it behind a TLS reverse proxy (wss://), and use --allow-origin
to restrict browser origins. Never expose an insecure-local relay through a proxy or tunnel.
Protocol version 2 requires a matching rebuilt game and relay.
"""


def _bundled_relay_script(max_players: int) -> bytes:
    """Embed server-owned build policy into the standalone, dependency-free relay."""
    if type(max_players) is not int or not 1 <= max_players <= MAX_PEERS_PER_ROOM:
        raise GameBuildError("invalid_project", "invalid normalized multiplayer player limit")
    source = RELAY_SCRIPT.read_bytes()
    if source.count(_RELAY_LIMIT_PLACEHOLDER) != 1:
        # Never publish a generic (uncapped) relay when an older or mismatched
        # packaged source is present. A prior build remains untouched.
        raise GameBuildError("unsupported_capability", "the bundled relay template cannot enforce the game player limit")
    policy = f"BUNDLED_MAX_PLAYERS: int | None = {max_players}".encode("ascii")
    return source.replace(_RELAY_LIMIT_PLACEHOLDER, policy, 1)


def relay_origin(settings: Mapping[str, Any]) -> str | None:
    """The ws/wss origin of an enabled multiplayer relay, or None (disabled or not a valid address)."""

    network = settings.get("network")
    if not isinstance(network, Mapping) or network.get("enabled") is not True:
        return None
    match = _RELAY_URL.fullmatch(str(network.get("serverUrl", "")).strip())
    if not match:
        return None
    scheme, host, port = match.group(1).lower(), match.group(2).lower(), match.group(3)
    if port is not None and not 0 < int(port) < 65536:
        return None
    return f"{scheme}://{host}" + (f":{port}" if port else "")

_MIME_EXTENSIONS = {
    "model/fbx": "fbx",
    "model/gltf-binary": "glb",
    "image/png": "png",
    "image/jpeg": "jpg",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/ogg": "ogg",
    "application/vnd.auvra.heightfield": "ahf",
    "application/vnd.auvra.splatmap": "splat",
    "application/vnd.auvra.foliage": "afo",
    "application/vnd.auvra.lightvolume": "alv",
    "application/vnd.auvra.skinpaint": "askp",
}
_GENERIC_MIME = "application/octet-stream"
_SAFE_ASSET_ID = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")
_HEX = frozenset("0123456789abcdef")
_RESERVED_ROOTS = ("game", BUILD_MARKER)
_CHUNK = 1024 * 1024
# Keep the game builder's boundary aligned with AssetStore's default 2 GiB limit.
_MAX_ASSET_BYTES = 2 * 1024**3

# Legacy byte readers remain accepted for small callers/tests; the native host
# returns (open binary stream, MIME, declared byte length) for bounded copying.
AssetReader = Callable[[str], tuple[bytes | bytearray | memoryview, str] | tuple[BinaryIO, str, int]]
# Streams a prepared model into the writer it is given; returns its (size, SHA-256 hex), or None
# when it is missing or corrupt. Errors raised by the writer pass through unchanged.
PreparedCopier = Callable[[str, Callable[[bytes], object]], "tuple[int, str] | None"]


class _PreparedTooLarge(Exception):
    """A prepared model went past the per-asset size limit while it was being copied."""
_BUNDLE_VERSION = re.compile(r"^[0-9]{1,9}(?:\.[0-9]{1,9}){0,2}$")
_MISSING_PLAYER = {
    "windows": "the Windows game player is not built; run cargo build --release in player-desktop on Windows "
               "(a packaged editor ships it as game-player/auvra-player.exe)",
    "linux": "the Linux game player is missing; build player-desktop on Linux or download the linux-x64 CI artifact "
             "to player-desktop/dist/linux-x64 (a packaged editor ships it in game-player/linux-x64)",
    "macos": "the macOS game player is missing; download the universal macOS CI artifact to player-desktop/dist/macos "
             "or build player-desktop on a Mac (a packaged editor ships it in game-player/macos)",
}


class GameBuildError(Exception):
    """A build failure with a stable ``code`` the host can map to UI copy."""

    def __init__(self, code: str, message: str) -> None:
        if code not in ERROR_CODES:
            raise ValueError(f"unknown game build error code: {code}")
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class _Layout:
    """Where one target puts the web files, the player binary and the notices."""

    web_root: str
    notices: str
    executable: str | None = None
    executable_mode: int | None = None
    bundle: str | None = None
    readme: str | None = None


@dataclass(frozen=True)
class BuildReport:
    """Summary of a published build. ``files`` and ``bytes`` include the marker."""

    build_id: str
    target: str
    files: int
    bytes: int
    assets: int
    levels: int
    warnings: tuple[str, ...]
    prepared_models: int = 0


def build_game(
    *,
    domains: Mapping[str, Sequence[Mapping[str, Any]]],
    read_asset: AssetReader,
    template_root: Path,
    destination: Path,
    target: Literal["web", "windows", "linux", "macos"],
    build_id: str,
    game_id: str,
    player_executable: Path | None = None,
    prepared: Mapping[str, Any] | None = None,
    read_prepared: Callable[[str], bytes | None] | None = None,
    copy_prepared: PreparedCopier | None = None,
) -> BuildReport:
    """Write a playable build into ``destination`` and publish it atomically.

    ``domains`` maps project domain names to their documents (a plain list or a
    ``{schemaVersion, documents}`` wrapper).  ``read_asset`` returns either
    legacy (bytes, MIME) or (open binary stream, MIME, declared size). Streamed
    assets are copied in bounded chunks and checked against their SHA-256 id.
    ``destination`` is only ever
    replaced when it is absent or already holds a marked Auvra build.
    A desktop build (``windows``, ``linux``, ``macos``) also needs that OS's
    ``player_executable`` (auvra-player), copied in as ``<Game Name>.exe`` next to
    the web files on Windows, as ``<game-slug>`` beside a ``game`` folder holding
    them on Linux, and as ``<Game Name>.app`` with the web files in
    ``Contents/Resources/game`` on macOS.  The player's Rust crate notices
    (``THIRD_PARTY_NOTICES.txt`` beside the binary) are appended to the build's
    ``THIRD_PARTY_NOTICES.txt``.
    ``prepared`` lists models the editor prepared ahead of the build
    ({version, textures, models: [{source, asset}]}) and ``read_prepared`` returns
    one's bytes, or None if it cannot be used; ``copy_prepared`` instead streams one
    into a writer in bounded chunks and returns its (size, SHA-256), or None, so a
    model of gigabytes is never held in memory.  They go in beside their sources as
    ordinary assets, the sources stay as the fallback, and none of it can fail a
    build; without them the pack is the sources alone.
    Every shipped asset carries its SHA-256, which the player checks as it downloads.
    A build interrupted while swapping folders is put right by the next one.
    """

    if target not in BUILD_TARGETS:
        raise GameBuildError("invalid_request", f"unsupported build target: {target!r}")
    for label, value in (("build id", build_id), ("game id", game_id)):
        if not isinstance(value, str) or not value.strip():
            raise GameBuildError("invalid_request", f"a {label} is required")
    if not callable(read_asset):
        raise GameBuildError("invalid_request", "an asset reader is required")
    template_root = Path(template_root)
    destination = Path(destination)
    if destination.name in ("", ".", ".."):
        raise GameBuildError("invalid_request", "the build destination must name a folder")

    warnings_from_recovery = recover_interrupted_publish(destination)
    _require_replaceable(destination)
    label = TARGET_LABELS[target]
    executable: bytes | None = None
    player_notices: bytes | None = None
    player_name = ""
    if target in DESKTOP_TARGETS:
        if player_executable is None or not Path(player_executable).is_file():
            raise GameBuildError("unsupported_capability", _MISSING_PLAYER[target])
        try:
            executable = Path(player_executable).read_bytes()
        except OSError as error:
            raise _filesystem_error(error, f"could not read the {label} game player") from error
        player_notices = _read_player_notices(Path(player_executable), label)
        player_name = Path(player_executable).name
    template = _read_template(template_root)
    content = _prepare_domains(domains)
    settings, levels = _resolve_settings(content)
    if settings.get("quality", {}).get("textureGraphCooking") == "always":
        content = without_baked_pictures(content)
    layout = _target_layout(target, settings["name"])
    warnings: list[str] = list(warnings_from_recovery)
    if executable is not None and player_notices is None:
        warnings.append(
            f"the {label} game player's third-party notices were not found beside "
            f"{player_name}; the build's {NOTICES_FILE} covers only the web player"
        )
    blueprint_id = settings.get("playerBlueprintId")
    if blueprint_id and blueprint_id not in {item["id"] for item in content["blueprints"]}:
        warnings.append(f"player blueprint {blueprint_id} does not exist; the default player is used")
    asset_ids = sorted(_referenced_asset_ids(content))
    for asset_id in asset_ids:
        if not asset_id or len(asset_id) > 128 or not set(asset_id) <= _SAFE_ASSET_ID:
            raise GameBuildError("invalid_project", f"invalid asset id: {asset_id!r}")

    parent = destination.parent
    try:
        parent.mkdir(parents=True, exist_ok=True)
        staging = Path(tempfile.mkdtemp(prefix=f".{destination.name}.staging-", dir=parent))
    except OSError as error:
        raise _filesystem_error(error, "could not prepare the build folder") from error

    web = layout.web_root
    try:
        records: list[dict[str, Any]] = []
        for entry in template:
            # The web player's notices become the build's combined notices file.
            relative = layout.notices if entry["path"] == NOTICES_FILE else web + entry["path"]
            _copy_verified(template_root, staging, entry, relative)
            records.append({**entry, "path": relative})
        origin = relay_origin(settings)
        if settings["network"].get("enabled") is True:
            if origin is None:
                warnings.append("multiplayer is on but the server address is not a ws:// or wss:// URL; the game will play offline")
            else:
                _allow_relay_origin(staging, f"{web}index.html", origin, records, warnings)
                port = re.search(r":(\d+)$", origin)
                max_players = settings["network"]["maxPlayers"]
                readme = _RELAY_README.format(name=settings["name"], port=port.group(1) if port else 7777,
                                              url=settings["network"]["serverUrl"], max_players=max_players)
                _write(staging, "server/relay.py", _bundled_relay_script(max_players), records)
                _write(staging, "server/README.txt", readme.encode("utf-8"), records)
        for domain in DOMAIN_NAMES:
            document = {"schemaVersion": SCHEMA_VERSION, "documents": content[domain]}
            _write(staging, f"{web}game/content/{domain}.json", canonical_json(document).encode("utf-8"), records)
        shipped: list[dict[str, Any]] = []
        for asset_id in asset_ids:
            with _load_asset(read_asset, asset_id) as (data, mime, declared_size):
                extension = _MIME_EXTENSIONS.get(mime, "bin")
                if extension == "bin" and mime != _GENERIC_MIME:
                    warnings.append(f"asset {asset_id} has unrecognised type {mime or 'unknown'}; shipped as .bin")
                file_name = f"{asset_id}.{extension}"
                relative = f"{web}game/assets/{file_name}"
                if declared_size is None:
                    # Backwards compatibility for byte-returning test/extension readers.
                    _write(staging, relative, data, records)
                    size = len(data)
                else:
                    size = _write_asset_stream(staging, relative, data, declared_size, asset_id, records)
                shipped.append({"id": asset_id, "file": file_name, "mime": mime or _GENERIC_MIME, "size": size,
                                "sha256": records[-1]["sha256"]})
        prepared_manifest = _write_prepared(staging, web, prepared, read_prepared, asset_ids, shipped, records, warnings,
                                            copy_prepared=copy_prepared)
        manifest = {
            "format": GAME_PACK_FORMAT,
            "schema": GAME_PACK_SCHEMA,
            "gameId": game_id,
            "name": settings["name"],
            "buildId": build_id,
            "startupLevelId": settings["startupLevelId"],
            "settings": settings,
            "levels": levels,
            "domains": list(DOMAIN_NAMES),
            "assets": shipped,
        }
        if prepared_manifest is not None:
            manifest["prepared"] = prepared_manifest
        _write(staging, f"{web}game/game.json", canonical_json(manifest).encode("utf-8"), records)
        if executable is not None and layout.executable is not None:
            _write(staging, layout.executable, executable, records, mode=layout.executable_mode)
            if layout.bundle is not None:
                plist = _info_plist(settings, game_id, layout.executable.rsplit("/", 1)[-1], warnings)
                _write(staging, f"{layout.bundle}/Contents/Info.plist", plist, records)
            if layout.readme is not None:
                _write(staging, layout.readme, _readme(target, settings["name"], layout.executable), records)
        if player_notices is not None:
            _append_notices(staging, player_notices, records, layout.notices)
        records.sort(key=lambda item: item["path"])
        marker = {
            "schema": BUILD_SCHEMA,
            "kind": BUILD_KIND,
            "buildId": build_id,
            "target": target,
            "files": records,
        }
        marker_bytes = canonical_json(marker).encode("utf-8")
        (staging / BUILD_MARKER).write_bytes(marker_bytes)
    except BaseException as error:
        shutil.rmtree(staging, ignore_errors=True)
        if isinstance(error, OSError):
            raise _filesystem_error(error, "could not write the build") from error
        raise

    warnings.extend(_publish(staging, destination))
    return BuildReport(
        build_id=build_id,
        target=target,
        files=len(records) + 1,
        bytes=sum(item["size"] for item in records) + len(marker_bytes),
        assets=len(shipped),
        levels=len(levels),
        warnings=tuple(warnings),
        prepared_models=len(prepared_manifest["models"]) if prepared_manifest is not None else 0,
    )


def _executable_name(game_name: Any) -> str:
    """A Windows-safe file stem for the game's exe and macOS app."""

    text = str(game_name or "").strip()
    safe = "".join(character if character.isalnum() or character in " -_" else "_" for character in text)
    safe = safe.strip(" ._")[:64]
    return safe or "Game"


def _linux_executable_name(game_name: Any) -> str:
    """A lower-case ASCII slug for the Linux executable; never the ``game`` folder's name."""

    text = str(game_name or "").strip().lower()
    words = "".join(character if character.isascii() and character.isalnum() else " " for character in text).split()
    slug = "-".join(words)[:64].strip("-")
    return "auvra-game" if slug in ("", "game") else slug


def _target_layout(target: str, game_name: Any) -> _Layout:
    if target == "windows":
        return _Layout("", NOTICES_FILE, executable=f"{_executable_name(game_name)}.exe")
    if target == "linux":
        return _Layout(
            "game/", NOTICES_FILE, executable=_linux_executable_name(game_name),
            executable_mode=EXECUTABLE_MODE, readme=README_FILE,
        )
    if target == "macos":
        stem = _executable_name(game_name)
        bundle = f"{stem}.app"
        return _Layout(
            f"{bundle}/Contents/Resources/game/", f"{bundle}/Contents/Resources/{NOTICES_FILE}",
            executable=f"{bundle}/Contents/MacOS/{stem}", executable_mode=EXECUTABLE_MODE,
            bundle=bundle, readme=README_FILE,
        )
    return _Layout("", NOTICES_FILE)


def _bundle_identifier(game_id: str) -> str:
    """``com.auvra.<game-id>`` limited to the characters macOS allows in a bundle id."""

    safe = "".join(character if character.isascii() and (character.isalnum() or character in "-.") else "-"
                   for character in game_id.strip())
    return f"com.auvra.{safe.strip('.-')[:128] or 'game'}"


def _info_plist(settings: Mapping[str, Any], game_id: str, executable: str, warnings: list[str]) -> bytes:
    name = str(settings["name"]).strip()
    info: dict[str, Any] = {
        "CFBundleDevelopmentRegion": "en",
        "CFBundleDisplayName": name,
        "CFBundleExecutable": executable,
        "CFBundleIdentifier": _bundle_identifier(game_id),
        "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundleName": name,
        "CFBundlePackageType": "APPL",
        "LSApplicationCategoryType": "public.app-category.games",
        "LSMinimumSystemVersion": MACOS_MINIMUM_SYSTEM_VERSION,
        "NSHighResolutionCapable": True,
    }
    version = settings.get("version")
    if isinstance(version, str) and version.strip():
        if _BUNDLE_VERSION.match(version.strip()):
            info["CFBundleShortVersionString"] = info["CFBundleVersion"] = version.strip()
        else:
            warnings.append(f"game version {version.strip()[:32]!r} is not like 1.2.3, so Info.plist has no version")
    return plistlib.dumps(info, fmt=plistlib.FMT_XML, sort_keys=True)


def _readme(target: str, game_name: Any, executable: str) -> bytes:
    """A short launch note for players of a Linux or macOS build (LF line endings)."""

    name = str(game_name).strip()
    if target == "linux":
        lines = [
            name, "",
            f"Start the game with ./{executable} from this folder, or double-click {executable}.",
            f"If it does not start, make it executable once: chmod +x {executable}",
            f"Keep the game folder next to {executable}; the game is served from it.", "",
            "The game needs the WebKitGTK 4.1 runtime, which most desktop Linux systems include:",
            "  Debian and Ubuntu: sudo apt install libwebkit2gtk-4.1-0",
            "  Fedora: sudo dnf install webkit2gtk4.1",
            "  Arch: sudo pacman -S webkit2gtk-4.1",
        ]
    else:
        app = executable.split("/", 1)[0]
        lines = [
            name, "",
            f"Open {app}. The app is not signed, so the first time right-click it, choose Open,",
            "then click Open again. On macOS 15 and later, try to open it once, then open",
            "System Settings > Privacy & Security and click Open Anyway.",
            "If macOS says the app is damaged, remove the download quarantine in Terminal:",
            f'  xattr -dr com.apple.quarantine "{app}"',
            f'If it still does not start, make it executable: chmod +x "{executable}"',
        ]
    return ("\n".join(lines) + "\n").encode("utf-8")


def _is_reparse(info: os.stat_result) -> bool:
    """Windows junctions and other reparse points must not be followed or removed."""
    return bool(getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0))


def is_marked_build(path: Path) -> bool:
    """Only a complete, unmodified build tree may be replaced; an unlisted file belongs to the user."""

    path = Path(path)
    try:
        root_info = path.lstat()
        marker_path = path / BUILD_MARKER
        marker_info = marker_path.lstat()
        if (not stat.S_ISDIR(root_info.st_mode) or _is_reparse(root_info)
                or not stat.S_ISREG(marker_info.st_mode) or _is_reparse(marker_info)):
            return False
        marker = json.loads(marker_path.read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
        return False

    if (not isinstance(marker, dict) or type(marker.get("schema")) is not int
            or marker["schema"] != BUILD_SCHEMA or marker.get("kind") != BUILD_KIND
            or not isinstance(marker.get("buildId"), str) or not marker["buildId"].strip()
            or marker.get("target") not in BUILD_TARGETS
            or not isinstance(marker.get("files"), list) or not marker["files"]):
        return False

    recorded: dict[str, dict[str, Any]] = {}
    folded: set[str] = set()
    directories: set[str] = set()
    for entry in marker["files"]:
        if not isinstance(entry, dict):
            return False
        relative, size, sha256 = entry.get("path"), entry.get("size"), entry.get("sha256")
        if (not _is_safe_relative(relative) or relative.casefold() == BUILD_MARKER.casefold()
                or relative.casefold() in folded
                or type(size) is not int or size < 0
                or not isinstance(sha256, str) or len(sha256) != 64 or not set(sha256) <= _HEX):
            return False
        if "mode" in entry and (type(entry["mode"]) is not int or entry["mode"] != EXECUTABLE_MODE):
            return False
        recorded[relative] = entry
        folded.add(relative.casefold())
        parts = relative.split("/")
        directories.update("/".join(parts[:i]) for i in range(1, len(parts)))

    # Do not follow links (including Windows junctions), or accept even an empty
    # unlisted directory. A marker's file list is an inventory, not permission to
    # recursively delete arbitrary additions beside those files.
    found: set[str] = set()
    pending = [(path, "")]
    try:
        while pending:
            directory, prefix = pending.pop()
            with os.scandir(directory) as entries:
                for entry in entries:
                    relative = prefix + entry.name
                    info = entry.stat(follow_symlinks=False)
                    if _is_reparse(info):
                        return False
                    if stat.S_ISDIR(info.st_mode):
                        if relative not in directories:
                            return False
                        pending.append((Path(entry.path), relative + "/"))
                    elif stat.S_ISREG(info.st_mode):
                        if relative != BUILD_MARKER and (
                                relative not in recorded or info.st_size != recorded[relative]["size"]):
                            return False
                        found.add(relative)
                    else:
                        return False
        if found != set(recorded) | {BUILD_MARKER}:
            return False

        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
        for relative, record in recorded.items():
            file = path.joinpath(*relative.split("/"))
            digest = hashlib.sha256()
            with os.fdopen(os.open(file, flags), "rb") as reader:
                info = os.fstat(reader.fileno())
                if (not stat.S_ISREG(info.st_mode) or _is_reparse(info)
                        or info.st_size != record["size"]):
                    return False
                for chunk in iter(lambda: reader.read(_CHUNK), b""):
                    digest.update(chunk)
            if digest.hexdigest() != record["sha256"]:
                return False
    except OSError:
        return False
    return True


def _normalize_max_players(value: Any) -> int:
    """Match normalizeNetworkSettings' numeric rounding, range and default."""
    # JSON booleans and strings are not JS numbers; Python bool is an int.
    if isinstance(value, int) and not isinstance(value, bool):
        return max(1, min(MAX_PEERS_PER_ROOM, value))
    if isinstance(value, float) and math.isfinite(value):
        bounded = max(1.0, min(float(MAX_PEERS_PER_ROOM), value))
        whole = math.floor(bounded)
        # Match Math.round (ties toward positive infinity) without Python's
        # ties-to-even round(), or a large-int to float conversion.
        return whole + int(bounded - whole >= 0.5)
    return DEFAULT_GAME_SETTINGS["network"]["maxPlayers"]


def normalize_game_settings(value: Any) -> dict[str, Any]:
    """Merge stored (possibly partial or older) settings over the defaults."""

    stored = dict(value) if isinstance(value, Mapping) else {}
    result = {**copy.deepcopy(DEFAULT_GAME_SETTINGS), **stored, "schema": 1}
    for key in _NESTED_SETTINGS:
        nested = stored.get(key)
        result[key] = {**DEFAULT_GAME_SETTINGS[key], **(dict(nested) if isinstance(nested, Mapping) else {})}
    result["network"]["maxPlayers"] = _normalize_max_players(result["network"]["maxPlayers"])
    return result


def _require_replaceable(destination: Path) -> None:
    if not destination.exists() and not destination.is_symlink():
        return
    if not is_marked_build(destination):
        raise GameBuildError("invalid_request", "destination is not an Auvra build or contains unlisted or modified files; nothing was replaced")


def _read_template(root: Path) -> list[dict[str, Any]]:
    try:
        raw = json.loads((root / TEMPLATE_MANIFEST).read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise GameBuildError("unsupported_capability", "the player template is not installed") from None
    except (OSError, ValueError):
        raise GameBuildError("unsupported_capability", "the player template manifest is unreadable") from None
    files = raw.get("files") if isinstance(raw, dict) else None
    if not isinstance(files, list) or not files:
        raise GameBuildError("unsupported_capability", "the player template manifest lists no files")
    entries: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in files:
        if not isinstance(item, dict):
            raise GameBuildError("unsupported_capability", "the player template manifest is malformed")
        path, size, sha256 = item.get("path"), item.get("size"), item.get("sha256")
        if not _is_safe_relative(path):
            raise GameBuildError("unsupported_capability", f"the player template lists an unsafe path: {path!r}")
        if path.split("/", 1)[0].lower() in _RESERVED_ROOTS:
            raise GameBuildError("unsupported_capability", f"the player template overlaps the game pack: {path}")
        if not isinstance(size, int) or isinstance(size, bool) or size < 0:
            raise GameBuildError("unsupported_capability", f"the player template size for {path} is invalid")
        if not isinstance(sha256, str) or len(sha256) != 64 or not set(sha256) <= _HEX:
            raise GameBuildError("unsupported_capability", f"the player template hash for {path} is invalid")
        if path.lower() in seen:
            raise GameBuildError("unsupported_capability", f"the player template lists {path} twice")
        seen.add(path.lower())
        entries.append({"path": path, "size": size, "sha256": sha256})
    return entries


def _is_safe_relative(path: Any) -> bool:
    if not isinstance(path, str) or not path or "\\" in path or ":" in path or "\0" in path:
        return False
    return all(segment not in ("", ".", "..") for segment in path.split("/"))


def _copy_verified(template_root: Path, staging: Path, entry: Mapping[str, Any], destination: str) -> None:
    relative = entry["path"]
    source = template_root.joinpath(*relative.split("/"))
    try:
        reader = source.open("rb")
    except OSError:
        raise GameBuildError("unsupported_capability", f"the player template is missing {relative}") from None
    digest = hashlib.sha256()
    written = 0
    with reader:
        target = staging.joinpath(*destination.split("/"))
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("wb") as writer:
            for chunk in iter(lambda: reader.read(_CHUNK), b""):
                digest.update(chunk)
                written += len(chunk)
                writer.write(chunk)
    if written != entry["size"] or digest.hexdigest() != entry["sha256"]:
        raise GameBuildError("unsupported_capability", f"the player template file {relative} is stale or corrupt")


def _allow_relay_origin(staging: Path, relative: str, origin: str, records: list[dict[str, Any]], warnings: list[str]) -> None:
    """Adds the relay origin to the staged player page's connect-src and updates its build record."""

    target = staging.joinpath(*relative.split("/"))
    html = target.read_text(encoding="utf-8")
    if html.count(_PLAYER_CONNECT_SRC + ";") != 1:
        warnings.append("the player page has no recognised connect-src; multiplayer connections may be blocked")
        return
    data = html.replace(_PLAYER_CONNECT_SRC + ";", f"{_PLAYER_CONNECT_SRC} {origin};").encode("utf-8")
    target.write_bytes(data)
    for record in records:
        if record["path"] == relative:
            record["size"] = len(data)
            record["sha256"] = hashlib.sha256(data).hexdigest()


def _write(staging: Path, relative: str, data: bytes, records: list[dict[str, Any]], *, mode: int | None = None) -> None:
    """Write and record one build file; ``mode`` marks an executable and is applied where supported."""

    target = staging.joinpath(*relative.split("/"))
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    record: dict[str, Any] = {"path": relative, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    if mode is not None:
        os.chmod(target, mode)
        record["mode"] = mode
    records.append(record)


def _read_player_notices(player_executable: Path, label: str) -> bytes | None:
    """The player's crate notices staged beside it, or None when absent (dev builds)."""

    path = player_executable.with_name(NOTICES_FILE)
    if not path.is_file():
        return None
    try:
        data = path.read_bytes()
    except OSError as error:
        raise _filesystem_error(error, f"could not read the {label} game player's notices") from error
    return data if data.strip() else None


def _append_notices(staging: Path, notices: bytes, records: list[dict[str, Any]], relative: str) -> None:
    """Append ``notices`` to the build's notices file at ``relative`` (or create it) and re-record it."""

    existing = next((item for item in records if item["path"] == relative), None)
    combined = notices.strip() + b"\n"
    if existing is not None:
        records.remove(existing)
        combined = staging.joinpath(*relative.split("/")).read_bytes().rstrip() + b"\n\n" + combined
    _write(staging, relative, combined, records)


@contextmanager
def _load_asset(read_asset: AssetReader, asset_id: str) -> Iterator[tuple[bytes | BinaryIO, str, int | None]]:
    """Own/close an asset stream, including when validation or staging fails."""

    try:
        result = read_asset(asset_id)
    except GameBuildError:
        raise
    except PermissionError as error:
        raise GameBuildError("locking", f"asset {asset_id} is locked: {error}") from error
    except (LookupError, OSError, ValueError) as error:
        raise GameBuildError("invalid_project", f"asset {asset_id} could not be read") from error
    if not isinstance(result, (tuple, list)) or len(result) not in (2, 3):
        # Even a malformed tuple may transfer ownership of an opened stream.
        # Close it before rejecting the shape, just as for invalid sizes.
        data = result[0] if isinstance(result, (tuple, list)) and result else None
        close = getattr(data, "close", None)
        if callable(close):
            close()
        raise GameBuildError("invalid_project", f"asset {asset_id} could not be read")

    data, mime = result[:2]
    essence = mime.split(";", 1)[0].strip().lower() if isinstance(mime, str) else ""
    if len(result) == 2 and isinstance(data, (bytes, bytearray, memoryview)):
        # Reject oversized legacy buffers before making another whole-size
        # allocation. For typed/multidimensional views len() is not byte size.
        byte_count = data.nbytes if isinstance(data, memoryview) else len(data)
        if byte_count > _MAX_ASSET_BYTES:
            raise GameBuildError("invalid_project", f"asset {asset_id} exceeds the build size limit")
        payload = bytes(data)
        if len(payload) > _MAX_ASSET_BYTES:
            raise GameBuildError("invalid_project", f"asset {asset_id} exceeds the build size limit")
        # The legacy bytes callback still promises content-addressed IDs.
        # Check the original identity before publishing the staged asset.
        if hashlib.sha256(payload).hexdigest() != asset_id:
            raise GameBuildError("invalid_project", f"asset {asset_id} does not match its declared SHA-256")
        yield payload, essence, None
        return

    if len(result) == 3 and callable(getattr(data, "read", None)) and callable(getattr(data, "close", None)):
        with closing(data):
            size = result[2]
            if type(size) is not int or not 0 <= size <= _MAX_ASSET_BYTES:
                raise GameBuildError("invalid_project", f"asset {asset_id} has an invalid size")
            yield data, essence, size
        return

    # The callback hands ownership of an opened stream to the builder, even if
    # it provided an invalid result shape. Don't leak its file descriptor.
    close = getattr(data, "close", None)
    if callable(close):
        close()
    raise GameBuildError("invalid_project", f"asset {asset_id} could not be read")


def _write_asset_stream(
    staging: Path,
    relative: str,
    stream: BinaryIO,
    expected_size: int,
    asset_id: str,
    records: list[dict[str, Any]],
) -> int:
    """Copy one project asset with a fixed-size buffer, validating bytes and SHA-256."""

    target = staging.joinpath(*relative.split("/"))
    target.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    written = 0
    with target.open("wb") as writer:
        while True:
            try:
                chunk = stream.read(_CHUNK)
            except PermissionError as error:
                raise GameBuildError("locking", f"asset {asset_id} is locked: {error}") from error
            except (LookupError, OSError, ValueError, TypeError) as error:
                raise GameBuildError("invalid_project", f"asset {asset_id} could not be read") from error
            if not isinstance(chunk, (bytes, bytearray, memoryview)):
                raise GameBuildError("invalid_project", f"asset {asset_id} returned invalid binary data")
            if not chunk:
                break
            if len(chunk) > _CHUNK or written + len(chunk) > expected_size:
                raise GameBuildError("invalid_project", f"asset {asset_id} exceeds its declared size")
            digest.update(chunk)
            writer.write(chunk)
            written += len(chunk)
    if written != expected_size or digest.hexdigest() != asset_id:
        raise GameBuildError("invalid_project", f"asset {asset_id} does not match its declared size or SHA-256")
    records.append({"path": relative, "size": written, "sha256": digest.hexdigest()})
    return written


def _write_prepared(
    staging: Path,
    web: str,
    prepared: Mapping[str, Any] | None,
    read_prepared: Callable[[str], bytes | None] | None,
    sources: Sequence[str],
    assets: list[dict[str, Any]],
    records: list[dict[str, Any]],
    warnings: list[str],
    *,
    copy_prepared: PreparedCopier | None = None,
) -> dict[str, Any] | None:
    """Writes the prepared models of sources this pack holds; returns the manifest's ``prepared``, if any."""

    if not isinstance(prepared, Mapping) or (read_prepared is None and copy_prepared is None):
        return None
    models: list[dict[str, str]] = []
    usable: dict[str, bool] = {}
    for entry in prepared.get("models") or ():
        source, asset = entry.get("source"), entry.get("asset")
        if source not in sources or not isinstance(asset, str) or not asset or len(asset) > 128 or not set(asset) <= _SAFE_ASSET_ID or asset in sources:
            continue
        if asset not in usable:
            file_name = f"{asset}.glb"
            relative = f"{web}game/assets/{file_name}"
            if copy_prepared is not None:
                copied = _copy_prepared(staging, relative, asset, copy_prepared)
                usable[asset] = copied is not None
                if copied is not None:
                    size, digest = copied
                    records.append({"path": relative, "size": size, "sha256": digest})
                    assets.append({"id": asset, "file": file_name, "mime": "model/gltf-binary", "size": size, "sha256": digest})
            else:
                try:
                    data = read_prepared(asset) if read_prepared is not None else None
                except (OSError, ValueError):
                    data = None
                usable[asset] = data is not None
                if data is not None:
                    _write(staging, relative, data, records)
                    assets.append({"id": asset, "file": file_name, "mime": "model/gltf-binary", "size": len(data),
                                   "sha256": records[-1]["sha256"]})
            if not usable[asset]:
                warnings.append(f"the prepared copy of asset {source} could not be used; the game loads its source")
        if usable[asset]:
            models.append({"source": source, "asset": asset})
    if not models:
        return None
    return {"version": prepared.get("version"), "textures": prepared.get("textures"), "models": models}


def _copy_prepared(staging: Path, relative: str, asset: str, copy_prepared: PreparedCopier) -> tuple[int, str] | None:
    """Stream one prepared model into the build in bounded chunks, never whole in memory.

    Returns its (size, SHA-256), or None after removing a partial copy when the model is missing,
    corrupt or too large. Failing to write the build itself still fails the build.
    """

    target = staging.joinpath(*relative.split("/"))
    target.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    digest = hashlib.sha256()
    result: tuple[int, str] | None = None
    with target.open("wb") as writer:
        def write(chunk: bytes) -> None:
            nonlocal written
            if not isinstance(chunk, (bytes, bytearray, memoryview)) or len(chunk) > _CHUNK:
                raise _PreparedTooLarge()
            written += len(chunk)
            if written > _MAX_ASSET_BYTES:
                raise _PreparedTooLarge()
            digest.update(chunk)
            writer.write(chunk)

        try:
            result = copy_prepared(asset, write)
        except (_PreparedTooLarge, ValueError):
            result = None
    # The store checks its own digest; this checks that what reached the build is what it vouched for.
    if (not isinstance(result, tuple) or len(result) != 2 or result[0] != written
            or not isinstance(result[1], str) or result[1] != digest.hexdigest()):
        target.unlink(missing_ok=True)
        return None
    return written, result[1]


def _prepare_domains(domains: Any) -> dict[str, list[dict[str, Any]]]:
    if not isinstance(domains, Mapping):
        raise GameBuildError("invalid_request", "project domains are required")
    unknown = sorted(str(name) for name in domains if name not in DOMAIN_NAMES)
    if unknown:
        raise GameBuildError("invalid_request", f"unknown project domains: {unknown}")
    prepared: dict[str, list[dict[str, Any]]] = {}
    for domain in DOMAIN_NAMES:
        documents = domains.get(domain) or ()
        if isinstance(documents, Mapping):
            documents = documents.get("documents") or ()
        if isinstance(documents, (str, bytes)) or not isinstance(documents, Sequence):
            raise GameBuildError("invalid_project", f"{domain} documents must be a list")
        items: list[dict[str, Any]] = []
        seen: set[str] = set()
        for document in documents:
            identity = document.get("id") if isinstance(document, Mapping) else None
            if not isinstance(identity, str) or not identity:
                raise GameBuildError("invalid_project", f"{domain} documents need a string id")
            if identity in seen:
                raise GameBuildError("invalid_project", f"duplicate {domain} document id {identity}")
            seen.add(identity)
            if domain == "metadata" and identity == EDITOR_STATE_DOCUMENT_ID:
                continue
            item = _plain(document, f"{domain} document {identity}")
            if domain == "textures":
                item.pop("generation", None)
            items.append(item)
        prepared[domain] = items
    return prepared


def _texture_mentions(value: Any, into: dict[str, int]) -> None:
    """Counts every string in a document, so a texture id anything names is seen however deep."""

    if isinstance(value, str):
        into[value] = into.get(value, 0) + 1
    elif isinstance(value, Mapping):
        for child in value.values():
            _texture_mentions(child, into)
    elif isinstance(value, (list, tuple)):
        for child in value:
            _texture_mentions(child, into)


def _applied_paint_input_texture_ids(content: Mapping[str, list[dict[str, Any]]]) -> set[str]:
    """Applied pictures read by whole Paint stacks referenced in texture graphs.

    Unlike ordinary material pictures, these must be shipped even in always-cook games.
    Legacy material documents may omit textureIds despite having paint.applied.textures.
    Folders need their own baked outputs and are deliberately not substituted.
    """
    paint_sources: set[str] = set()
    for material in content.get("materials", []):
        stored = material.get("textureGraph")
        graph = stored.get("graph") if isinstance(stored, Mapping) else None
        nodes = graph.get("nodes") if isinstance(graph, Mapping) else None
        if not isinstance(nodes, list):
            continue
        for node in nodes:
            if not isinstance(node, Mapping):
                continue
            params = node.get("params")
            if not isinstance(params, Mapping):
                continue
            if node.get("type") in ("subgraph", "iterate"):
                used = params.get("graph")
                if isinstance(used, str) and used.startswith("paint:"):
                    source, _, folder = used[len("paint:"):].partition(":")
                    if source and not folder:
                        paint_sources.add(source)
            if node.get("type") == "paintStack" and not params.get("folder"):
                source = params.get("asset")
                if isinstance(source, str) and source:
                    paint_sources.add(source)

    protected: set[str] = set()
    for material in content.get("materials", []):
        if material.get("id") not in paint_sources:
            continue
        paint = material.get("paint")
        applied = paint.get("applied") if isinstance(paint, Mapping) else None
        pictures = applied.get("textures") if isinstance(applied, Mapping) else None
        # Generic material pictures may come from a different procedural graph.
        if isinstance(pictures, Mapping):
            protected.update(value for value in pictures.values() if isinstance(value, str) and value)
    return protected


def without_baked_pictures(content: dict[str, list[dict[str, Any]]]) -> dict[str, list[dict[str, Any]]]:
    """For a game that always cooks its texture graphs (runtime/materials/materialCooking.ts): the content without the
    pictures those graphs baked, which the game makes itself, so they are not shipped. A picture anything else names (a
    model, a decal, another material) stays."""

    baked: set[str] = set()
    own_mentions: dict[str, int] = {}
    for material in content.get("materials", []):
        stored = material.get("textureGraph")
        if not isinstance(stored, Mapping) or stored.get("library") is True or not isinstance(stored.get("graph"), Mapping):
            continue
        baked_record = stored.get("baked")
        outputs = baked_record.get("textures") if isinstance(baked_record, Mapping) else None
        if not isinstance(outputs, Mapping):
            continue
        pictures = material.get("pictures")
        mirror_pictures = pictures if isinstance(pictures, Mapping) else {}
        paint = material.get("paint")
        applied = paint.get("applied") if isinstance(paint, Mapping) else None
        applied_textures = applied.get("textures") if isinstance(applied, Mapping) else None
        applied_pictures = applied_textures if isinstance(applied_textures, Mapping) else {}
        # Count references at actual output locations instead of assuming
        # every material has the same optional mirrors for every channel.
        mirrored_ids: dict[str, int] = {}
        for channel, texture_id in outputs.items():
            if not isinstance(texture_id, str) or not texture_id:
                continue
            baked.add(texture_id)
            own_mentions[texture_id] = own_mentions.get(texture_id, 0) + 1
            mirrored_ids[texture_id] = mirrored_ids.get(texture_id, 0) + 1
            if mirror_pictures.get(channel) == texture_id:
                own_mentions[texture_id] += 1
            # A paint-applied image can be this material's own baked output.
            # Whole Paint stack consumers still protect it explicitly below.
            if applied_pictures.get(channel) == texture_id:
                own_mentions[texture_id] += 1
        texture_ids = material.get("textureIds")
        if isinstance(texture_ids, (list, tuple)):
            for texture_id in texture_ids:
                if not isinstance(texture_id, str) or not mirrored_ids.get(texture_id, 0):
                    continue
                # A repeated baked output can have multiple channels. Only
                # exclude as many list entries as there are baked channels.
                own_mentions[texture_id] += 1
                mirrored_ids[texture_id] -= 1
    if not baked:
        return content
    mentions: dict[str, int] = {}
    for domain, documents in content.items():
        if domain == "textures":
            continue
        for document in documents:
            _texture_mentions(document, mentions)
    protected_pictures = _applied_paint_input_texture_ids(content)
    dropped = {texture_id for texture_id in baked
               if mentions.get(texture_id, 0) == own_mentions.get(texture_id, 0)
               and texture_id not in protected_pictures}
    if not dropped:
        return content
    return {**content, "textures": [item for item in content.get("textures", []) if item.get("id") not in dropped]}


def _plain(value: Any, label: str) -> Any:
    """Deep-copy into JSON-native containers, rejecting non-JSON values."""

    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise GameBuildError("invalid_project", f"{label} contains a non-finite number")
        return value
    if isinstance(value, Mapping):
        result: dict[str, Any] = {}
        for key, child in value.items():
            if not isinstance(key, str):
                raise GameBuildError("invalid_project", f"{label} has a non-string key")
            result[key] = _plain(child, label)
        return result
    if isinstance(value, (list, tuple)):
        return [_plain(child, label) for child in value]
    raise GameBuildError("invalid_project", f"{label} contains a value that is not JSON")


def _resolve_settings(content: Mapping[str, list[dict[str, Any]]]) -> tuple[dict[str, Any], list[dict[str, str]]]:
    stored = next(
        (item.get("settings") for item in content["metadata"] if item["id"] == GAME_SETTINGS_DOCUMENT_ID),
        None,
    )
    if isinstance(stored, Mapping):
        network = stored.get("network")
        if isinstance(network, Mapping) and "hostToken" in network:
            # Both the resolved manifest and the raw metadata document ship
            # in the build. Reject before staging either, rather than risk
            # exposing an accidentally persisted runtime credential.
            raise GameBuildError("invalid_project",
                                 "Remove the saved multiplayer host credential from project settings; "
                                 "enter it only in the running game")
    settings = normalize_game_settings(stored)
    if not isinstance(settings.get("name"), str) or not settings["name"].strip():
        settings["name"] = DEFAULT_GAME_SETTINGS["name"]
    levels = [
        {"id": item["id"], "name": item["name"] if isinstance(item.get("name"), str) else item["id"]}
        for item in content["levels"]
    ]
    if not levels:
        raise GameBuildError("invalid_project", "the project has no levels to play")
    startup = settings.get("startupLevelId")
    if startup in (None, ""):
        startup = levels[0]["id"]
    if not isinstance(startup, str) or startup not in {level["id"] for level in levels}:
        raise GameBuildError("invalid_project", f"the startup level {startup!r} does not exist")
    settings["startupLevelId"] = startup
    blueprint = settings.get("playerBlueprintId")
    if blueprint == "" or (blueprint is not None and not isinstance(blueprint, str)):
        settings["playerBlueprintId"] = None
    return settings, levels


def _referenced_asset_ids(content: Mapping[str, list[dict[str, Any]]]) -> set[str]:
    """Collect ids under ``assetId``/``*AssetId`` keys and ``assetIds``/``*AssetIds`` lists."""

    references: set[str] = set()

    def collect(value: Any) -> None:
        if isinstance(value, dict):
            for key, child in value.items():
                if (key == "assetId" or key.endswith("AssetId")) and isinstance(child, str) and child:
                    references.add(child)
                elif (key == "assetIds" or key.endswith("AssetIds")) and isinstance(child, list):
                    references.update(item for item in child if isinstance(item, str) and item)
                collect(child)
        elif isinstance(value, list):
            for child in value:
                collect(child)

    for documents in content.values():
        collect(documents)
    # Paint's applied values are *texture document IDs*, not asset file IDs. Keeping
    # their texture documents in without_baked_pictures() is what ensures the actual
    # assetId fields above are included; do not add texture IDs as file IDs here.
    return references


def _aside(destination: Path) -> Path:
    """Where the previous build waits while the new one takes its place: one known name, so a
    build interrupted between the two renames can always be found and put back."""

    return destination.with_name(f".{destination.name}.previous")


def _sync_directory(path: Path) -> None:
    """Make renames in ``path`` durable where the platform allows it (not on Windows)."""

    if os.name == "nt":
        return
    try:
        handle = os.open(path, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(handle)
    except OSError:
        pass
    finally:
        os.close(handle)


def recover_interrupted_publish(destination: Path) -> list[str]:
    """Put right a build that stopped between moving the previous build aside and publishing.

    With the destination missing, the previous build waiting aside goes back in its place. With
    both there, the new build was published and only the old one's removal was cut short.
    Anything aside that is not an unmodified Auvra build is left alone. Returns warnings.
    """

    destination = Path(destination)
    warnings: list[str] = []
    asides = [_aside(destination)]
    # Builds from before the aside had one name used a random suffix.
    try:
        asides += sorted(destination.parent.glob(f".{glob_escape(destination.name)}.previous-*"))
    except OSError:
        pass
    present = destination.exists() or destination.is_symlink()
    for aside in asides:
        if not (aside.exists() or aside.is_symlink()) or not is_marked_build(aside):
            continue
        if not present:
            try:
                os.replace(aside, destination)
            except OSError as error:
                raise _filesystem_error(error, f"an interrupted build left the previous build at {aside}, and it could not be put back") from error
            _sync_directory(destination.parent)
            warnings.append("an earlier build was interrupted; the previous build was put back first")
            present = True
        elif is_marked_build(destination):
            try:
                shutil.rmtree(aside)
            except OSError:
                warnings.append(f"the previous build at {aside} could not be removed")
    return warnings


def _publish(staging: Path, destination: Path) -> list[str]:
    """Swap ``staging`` in as ``destination``; returns non-fatal warnings.

    The previous build goes aside under one known name first, and each rename is made durable,
    so a crash between them leaves something ``recover_interrupted_publish`` can put back.
    """

    try:
        warnings = recover_interrupted_publish(destination)
        _require_replaceable(destination)
    except GameBuildError:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    aside: Path | None = None
    if destination.exists() or destination.is_symlink():
        aside = _aside(destination)
        if aside.exists() or aside.is_symlink():
            # Something of the user's has that name; never move a build onto it.
            aside = destination.with_name(f".{destination.name}.previous-{uuid.uuid4().hex}")
        try:
            os.replace(destination, aside)
        except OSError as error:
            shutil.rmtree(staging, ignore_errors=True)
            raise _filesystem_error(error, "the previous build is in use and could not be replaced") from error
        _sync_directory(destination.parent)
    try:
        os.replace(staging, destination)
    except OSError as error:
        message = "could not publish the build"
        if aside is not None:
            try:
                os.replace(aside, destination)
            except OSError:
                message += f"; the previous build was kept at {aside}"
        shutil.rmtree(staging, ignore_errors=True)
        raise _filesystem_error(error, message) from error
    _sync_directory(destination.parent)
    if aside is not None:
        if not is_marked_build(aside):
            warnings.append(f"the previous build at {aside} changed during the build and was kept")
        else:
            try:
                shutil.rmtree(aside)
            except OSError:
                warnings.append(f"the previous build at {aside} could not be removed")
    return warnings


def _filesystem_error(error: OSError, message: str) -> GameBuildError:
    if isinstance(error, PermissionError):
        return GameBuildError("locking", f"{message}: {error}")
    return GameBuildError("invalid_request", f"{message}: {error}")
