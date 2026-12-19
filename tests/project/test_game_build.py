from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import tempfile
import tracemalloc
import unittest
from pathlib import Path
import unittest.mock as mock

from Auvra.project import game_build as game_build_module
from Auvra.project.game_build import BUILD_MARKER, GameBuildError, build_game
from Auvra.project.schemas import DOMAIN_NAMES

# Content-addressed fixtures: even the legacy byte reader must return
# bytes whose SHA-256 matches the identity declared by the document.
MODEL_ID = hashlib.sha256(b"fbx-bytes").hexdigest()
TEXTURE_ID = hashlib.sha256(b"png-bytes").hexdigest()
UNUSED_ID = hashlib.sha256(b"never-shipped").hexdigest()
HEIGHTFIELD_ID = hashlib.sha256(b"heights").hexdigest()

ASSETS = {
    MODEL_ID: (b"fbx-bytes", "model/fbx"),
    TEXTURE_ID: (b"png-bytes", "image/png"),
    UNUSED_ID: (b"never-shipped", "audio/ogg"),
    HEIGHTFIELD_ID: (b"heights", "application/vnd.auvra.heightfield"),
}

TEMPLATE_FILES = {
    "index.html": b"<!doctype html><title>Player</title>",
    "assets/player.js": b"console.log('player');",
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def project_domains(**overrides):
    domains = {
        "metadata": [
            {"id": "editor-state", "camera": {"x": 1}},
            {"id": "game-settings", "settings": {"name": "Demo", "quality": {"fov": 75}}},
        ],
        "levels": [{"id": "level-1", "name": "First"}, {"id": "level-2", "name": "Second"}],
        "models": [{"id": "model-1", "name": "Hero", "assetId": MODEL_ID}],
        "textures": [{
            "id": "texture-1", "name": "Skin", "assetId": TEXTURE_ID,
            "generation": {"providerId": "p", "artifactSha256": TEXTURE_ID, "inputAssetIds": [UNUSED_ID]},
        }],
        "objects": [{
            "id": "terrain", "levelId": "level-2", "name": "Ground", "type": "terrain",
            "terrainData": {"heightfield": {"assetId": HEIGHTFIELD_ID}},
        }],
    }
    domains.update(overrides)
    return domains


class GameBuildTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.template = self.root / "template"
        for relative, data in TEMPLATE_FILES.items():
            path = self.template / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        manifest = {"files": [{"path": p, "size": len(d), "sha256": sha256(d)} for p, d in TEMPLATE_FILES.items()]}
        (self.template / "player-template.json").write_text(json.dumps(manifest), encoding="utf-8")
        self.output = self.root / "builds"
        self.destination = self.output / "Demo"
        self.reads: list[str] = []

    def tearDown(self):
        self.tmp.cleanup()

    def read_asset(self, asset_id):
        self.reads.append(asset_id)
        return ASSETS[asset_id]

    def build(self, build_id="build-1", **overrides):
        options = dict(
            domains=project_domains(), read_asset=self.read_asset, template_root=self.template,
            destination=self.destination, target="web", build_id=build_id, game_id="game-1",
        )
        options.update(overrides)
        return build_game(**options)

    def load(self, relative):
        return json.loads((self.destination / relative).read_text(encoding="utf-8"))

    def assert_no_leftovers(self):
        self.assertEqual(sorted(p.name for p in self.output.iterdir() if p.name != self.destination.name), [])

    def test_happy_path_layout_and_manifest(self):
        report = self.build()
        for relative, data in TEMPLATE_FILES.items():
            self.assertEqual((self.destination / relative).read_bytes(), data)
        self.assertFalse((self.destination / "player-template.json").exists())
        manifest = self.load("game/game.json")
        self.assertEqual(manifest["format"], "auvra.game")
        self.assertEqual(manifest["schema"], 1)
        self.assertEqual((manifest["gameId"], manifest["buildId"], manifest["name"]), ("game-1", "build-1", "Demo"))
        self.assertEqual(manifest["startupLevelId"], "level-1")
        self.assertEqual(manifest["settings"]["startupLevelId"], "level-1")
        self.assertEqual(manifest["settings"]["quality"], {"shadows": True, "postProcessing": True, "maxDpr": 2, "fov": 75, "meshLod": True, "occlusionCulling": True, "textureCompression": True, "antiAliasing": "temporal", "renderScale": 1, "loadLevelsOnDemand": True, "assetMemoryMb": 2048, "renderer": "auto", "shadowPages": False, "textureGraphCooking": "capable"})
        self.assertEqual(manifest["settings"]["navigation"], {"agentRadius": 0.4, "agentHeight": 1.8, "maxSlopeDegrees": 40, "maxStepHeight": 0.35})
        self.assertEqual(manifest["levels"], [{"id": "level-1", "name": "First"}, {"id": "level-2", "name": "Second"}])
        self.assertEqual(manifest["domains"], list(DOMAIN_NAMES))
        # Every shipped asset carries the checksum of the file written, for the player to check.
        for entry in manifest["assets"]:
            self.assertEqual(entry["sha256"], sha256((self.destination / "game/assets" / entry["file"]).read_bytes()))
        self.assertEqual([{key: value for key, value in entry.items() if key != "sha256"} for entry in manifest["assets"]], sorted([
            {"id": MODEL_ID, "file": f"{MODEL_ID}.fbx", "mime": "model/fbx", "size": 9},
            {"id": TEXTURE_ID, "file": f"{TEXTURE_ID}.png", "mime": "image/png", "size": 9},
            {"id": HEIGHTFIELD_ID, "file": f"{HEIGHTFIELD_ID}.ahf", "mime": "application/vnd.auvra.heightfield", "size": 7},
        ], key=lambda item: item["id"]))
        self.assertEqual((self.destination / "game/assets" / f"{MODEL_ID}.fbx").read_bytes(), b"fbx-bytes")
        for domain in DOMAIN_NAMES:
            self.assertEqual(self.load(f"game/content/{domain}.json")["schemaVersion"], 1)
        marker = self.load(BUILD_MARKER)
        self.assertEqual((marker["schema"], marker["kind"], marker["buildId"], marker["target"]),
                         (1, "auvra-game-build", "build-1", "web"))
        for item in marker["files"]:
            data = (self.destination / item["path"]).read_bytes()
            self.assertEqual((item["size"], item["sha256"]), (len(data), sha256(data)))
        written = sorted(p.relative_to(self.destination).as_posix() for p in self.destination.rglob("*") if p.is_file())
        self.assertEqual(written, sorted([item["path"] for item in marker["files"]] + [BUILD_MARKER]))
        self.assertEqual((report.files, report.assets, report.levels, report.warnings), (len(written), 3, 2, ()))
        self.assertEqual(report.bytes, sum((self.destination / p).stat().st_size for p in written))
        self.assert_no_leftovers()

    def test_legacy_bytes_reader_verifies_content_identity_before_publish(self):
        self.build("baseline")
        baseline = (self.destination / BUILD_MARKER).read_bytes()
        correct = b"legacy-content-addressed"
        asset_id = sha256(correct)
        domains = project_domains(
            models=[{"id": "model-1", "name": "Legacy", "assetId": asset_id}],
            textures=[], objects=[],
        )
        with self.assertRaisesRegex(GameBuildError, "SHA-256"):
            self.build("bad", domains=domains, read_asset=lambda _: (b"corrupted", "model/fbx"))
        self.assertEqual((self.destination / BUILD_MARKER).read_bytes(), baseline)
        self.assert_no_leftovers()

        report = self.build("good", domains=domains, read_asset=lambda _: (correct, "model/fbx"))
        self.assertEqual(report.assets, 1)
        self.assertEqual((self.destination / "game/assets" / f"{asset_id}.fbx").read_bytes(), correct)
        manifest = self.load("game/game.json")
        self.assertEqual(manifest["assets"][0]["id"], asset_id)

    def test_large_streamed_asset_is_bounded_and_manifest_matches(self):
        block = b"x" * (1024 * 1024)
        remainder = 137
        byte_count = 24 * len(block) + remainder
        digest = hashlib.sha256()
        for _ in range(24):
            digest.update(block)
        digest.update(block[:remainder])
        asset_id = digest.hexdigest()

        class PatternStream:
            def __init__(self):
                self.remaining = byte_count
                self.requested: list[int] = []
                self.closed = False

            def read(self, size=-1):
                self.requested.append(size)
                if not 0 < size <= 1024 * 1024:
                    raise AssertionError("asset stream must use bounded positive reads")
                chunk = block[:min(size, self.remaining)]
                self.remaining -= len(chunk)
                return chunk

            def close(self):
                self.closed = True

        stream = PatternStream()
        domains = project_domains(
            models=[{"id": "model-1", "name": "Large", "assetId": asset_id}],
            textures=[], objects=[],
        )
        tracemalloc.start()
        try:
            report = self.build(domains=domains, read_asset=lambda _: (stream, "model/fbx", byte_count))
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        self.assertTrue(stream.closed)
        self.assertEqual(stream.remaining, 0)
        self.assertTrue(stream.requested)
        self.assertLessEqual(max(stream.requested), 1024 * 1024)
        # A build must not materialize the complete 24 MiB asset in Python.
        self.assertLess(peak, 8 * 1024 * 1024)
        asset_path = self.destination / "game" / "assets" / f"{asset_id}.fbx"
        self.assertEqual(asset_path.stat().st_size, byte_count)
        with asset_path.open("rb") as reader:
            self.assertEqual(hashlib.file_digest(reader, "sha256").hexdigest(), asset_id)
        self.assertEqual(self.load("game/game.json")["assets"], [
            {"id": asset_id, "file": f"{asset_id}.fbx", "mime": "model/fbx", "size": byte_count, "sha256": asset_id},
        ])
        record = next(item for item in self.load(BUILD_MARKER)["files"] if item["path"].endswith(f"{asset_id}.fbx"))
        self.assertEqual((record["size"], record["sha256"]), (byte_count, asset_id))
        self.assertEqual(report.assets, 1)
        self.assert_no_leftovers()

    def test_streamed_asset_errors_preserve_previously_published_build(self):
        self.build("baseline")
        marker = (self.destination / BUILD_MARKER).read_bytes()
        expected_id = sha256(b"correct")
        domains = project_domains(
            models=[{"id": "model-1", "name": "Hero", "assetId": expected_id}],
            textures=[], objects=[],
        )

        for name, payload, declared_size in (
            ("wrong_hash", b"tampered", len(b"tampered")),
            ("truncated", b"ab", 3),
            ("oversized", b"ab", 1),
            ("too_big", b"", 2 * 1024**3 + 1),
            ("negative", b"", -1),
        ):
            with self.subTest(name=name):
                stream = io.BytesIO(payload)
                with self.assertRaises(GameBuildError) as caught:
                    self.build("rejected", domains=domains, read_asset=lambda _: (stream, "model/fbx", declared_size))
                self.assertEqual(caught.exception.code, "invalid_project")
                self.assertTrue(stream.closed)
                self.assertEqual((self.destination / BUILD_MARKER).read_bytes(), marker)
                self.assert_no_leftovers()

    def test_malformed_stream_reader_shape_closes_handle_and_legacy_size_prechecked(self):
        asset_id = sha256(b"abc")
        domains = project_domains(
            models=[{"id": "model-1", "name": "Hero", "assetId": asset_id}],
            textures=[], objects=[],
        )
        for shape in ("missing_fields", "extra_fields"):
            with self.subTest(shape=shape):
                stream = io.BytesIO(b"abc")
                result = (stream,) if shape == "missing_fields" else (stream, "model/fbx", 3, "extra")
                with self.assertRaises(GameBuildError) as caught:
                    self.build(domains=domains, read_asset=lambda _: result)
                self.assertEqual(caught.exception.code, "invalid_project")
                self.assertTrue(stream.closed)
                self.assert_no_leftovers()

        class ReportedHugeBytes(bytes):
            def __len__(self):
                return 2 * 1024**3 + 1

            def __bytes__(self):
                raise AssertionError("oversized legacy asset must be rejected before copying")

        with self.assertRaises(GameBuildError) as caught:
            self.build(domains=domains, read_asset=lambda _: (ReportedHugeBytes(b"abc"), "model/fbx"))
        self.assertEqual(caught.exception.code, "invalid_project")
        self.assert_no_leftovers()

    def test_stream_reader_rejects_unbounded_chunks_and_maps_locked_reads(self):
        expected_id = sha256(b"abc")
        domains = project_domains(
            models=[{"id": "model-1", "name": "Hero", "assetId": expected_id}],
            textures=[], objects=[],
        )

        class OvereagerStream(io.BytesIO):
            def read(self, size=-1):
                return b"x" * (size + 1)

        stream = OvereagerStream()
        with self.assertRaises(GameBuildError) as caught:
            self.build(domains=domains, read_asset=lambda _: (stream, "model/fbx", 1024 * 1024 + 1))
        self.assertEqual(caught.exception.code, "invalid_project")
        self.assertTrue(stream.closed)
        self.assert_no_leftovers()

        class LockedStream(io.BytesIO):
            def read(self, size=-1):
                raise PermissionError("locked during asset copy")

        locked = LockedStream(b"abc")
        with self.assertRaises(GameBuildError) as caught:
            self.build(domains=domains, read_asset=lambda _: (locked, "model/fbx", 3))
        self.assertEqual(caught.exception.code, "locking")
        self.assertTrue(locked.closed)
        self.assert_no_leftovers()

    def test_windows_build_ships_the_player_named_after_the_game(self):
        player = self.root / "auvra-player.exe"
        player.write_bytes(b"MZ-player")
        report = self.build(target="windows", player_executable=player)
        self.assertEqual((self.destination / "Demo.exe").read_bytes(), b"MZ-player")
        self.assertTrue((self.destination / "index.html").exists())
        marker = self.load(BUILD_MARKER)
        self.assertEqual(marker["target"], "windows")
        self.assertIn("Demo.exe", [item["path"] for item in marker["files"]])
        self.assertEqual(report.target, "windows")

    def test_windows_build_without_player_is_unsupported(self):
        with self.assertRaises(GameBuildError) as raised:
            self.build(target="windows", player_executable=self.root / "missing.exe")
        self.assertEqual(raised.exception.code, "unsupported_capability")
        self.assertFalse(self.destination.exists())

    def test_editor_only_data_is_stripped(self):
        self.build()
        metadata = self.load("game/content/metadata.json")["documents"]
        self.assertEqual([item["id"] for item in metadata], ["game-settings"])
        texture = self.load("game/content/textures.json")["documents"][0]
        self.assertNotIn("generation", texture)

    def test_unreferenced_asset_is_excluded(self):
        self.build()
        self.assertNotIn(UNUSED_ID, self.reads)
        self.assertFalse(any(UNUSED_ID in p.name for p in (self.destination / "game/assets").iterdir()))
        self.assertNotIn(UNUSED_ID, [item["id"] for item in self.load("game/game.json")["assets"]])

    def test_overwrites_a_marked_build(self):
        self.build("build-1")
        player = self.root / "auvra-player.exe"
        player.write_bytes(b"MZ-player")
        report = self.build("build-2", target="windows", player_executable=player)
        self.assertEqual(report.build_id, "build-2")
        self.assertEqual(self.load("game/game.json")["buildId"], "build-2")
        self.assertEqual(self.load(BUILD_MARKER)["target"], "windows")
        self.assertEqual((self.destination / "Demo.exe").read_bytes(), b"MZ-player")
        self.assert_no_leftovers()

    def assert_rebuild_refused_without_deleting(self):
        with self.assertRaises(GameBuildError) as caught:
            self.build("build-2")
        self.assertEqual(caught.exception.code, "invalid_request")
        self.assertTrue(self.destination.is_dir())
        self.assert_no_leftovers()

    def test_rebuild_refuses_user_added_files_and_nested_folders(self):
        self.build()
        user_files = {
            "important-user-notes.txt": b"personal notes",
            "save-backup.zip": b"saved progress",
            "mods/custom/data.json": b'{"mod":true}',
            "game/assets/user-textures/favorite.png": b"custom texture",
        }
        for relative, data in user_files.items():
            path = self.destination / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        self.assert_rebuild_refused_without_deleting()
        for relative, data in user_files.items():
            self.assertEqual((self.destination / relative).read_bytes(), data)
        self.assertEqual(self.load("game/game.json")["buildId"], "build-1")

    def test_rebuild_refuses_unlisted_empty_folders_and_build_lookalike_files(self):
        self.build()
        (self.destination / "mods" / "empty").mkdir(parents=True)
        lookalikes = [
            self.destination / "assets" / "player.js.map",
            self.destination / "game" / "assets" / (("e" * 64) + ".png"),
            self.destination / "game" / "content" / "levels.json.backup",
        ]
        for path in lookalikes:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"user, not build")
        self.assert_rebuild_refused_without_deleting()
        self.assertTrue((self.destination / "mods" / "empty").is_dir())
        for path in lookalikes:
            self.assertEqual(path.read_bytes(), b"user, not build")

    def test_rebuild_refuses_modified_build_outputs(self):
        self.build()
        player = self.destination / "assets/player.js"
        player.write_bytes(b"my locally modified player")
        self.assert_rebuild_refused_without_deleting()
        self.assertEqual(player.read_bytes(), b"my locally modified player")
        self.assertEqual(self.load(BUILD_MARKER)["buildId"], "build-1")

    def test_missing_corrupt_or_forged_marker_cannot_authorize_rebuild(self):
        self.build()
        marker_path = self.destination / BUILD_MARKER
        original = self.load(BUILD_MARKER)
        cases = (
            None,
            "{corrupt json",
            json.dumps({**original, "files": []}),
            json.dumps({**original, "files": [{"path": "assets/player.js"}]}),
            json.dumps({**original, "files": [{**original["files"][0], "sha256": "0" * 64}]}),
        )
        for marker in cases:
            with self.subTest(marker=marker):
                if marker is None:
                    marker_path.unlink(missing_ok=True)
                else:
                    marker_path.write_text(marker, encoding="utf-8")
                self.assert_rebuild_refused_without_deleting()
                self.assertEqual(self.load("game/game.json")["buildId"], "build-1")
        marker_path.write_text(json.dumps(original), encoding="utf-8")

        # A marker with the right header but no verified file inventory is not proof of ownership.
        marker_path.write_text(json.dumps({"schema": 1, "kind": "auvra-game-build", "files": []}), encoding="utf-8")
        self.assert_rebuild_refused_without_deleting()

    def test_unsafe_and_duplicate_manifest_entries_are_rejected(self):
        self.build()
        marker_path = self.destination / BUILD_MARKER
        original = self.load(BUILD_MARKER)
        valid = {"size": 0, "sha256": sha256(b"")}
        for unsafe in ("../outside", "game/../../outside", "/absolute", "C:/outside", "game\\outside", "game//outside", BUILD_MARKER):
            with self.subTest(unsafe=unsafe):
                marker_path.write_text(json.dumps({
                    **original, "files": [*original["files"], {"path": unsafe, **valid}],
                }), encoding="utf-8")
                self.assert_rebuild_refused_without_deleting()
        with self.subTest(duplicate="case-insensitive"):
            entry = original["files"][0]
            marker_path.write_text(json.dumps({
                **original, "files": [*original["files"], {**entry, "path": entry["path"].upper()}],
            }), encoding="utf-8")
            self.assert_rebuild_refused_without_deleting()

    def test_rebuild_rejects_symlinks_instead_of_following_or_deleting_them(self):
        self.build()
        outside = self.root / "outside-user-file"
        outside.write_bytes(TEMPLATE_FILES["index.html"])
        generated = self.destination / "index.html"
        generated.unlink()
        try:
            generated.symlink_to(outside)
        except (OSError, NotImplementedError) as error:
            self.skipTest(f"symlinks are unavailable: {error}")
        self.assert_rebuild_refused_without_deleting()
        self.assertTrue(generated.is_symlink())
        self.assertEqual(outside.read_bytes(), TEMPLATE_FILES["index.html"])

        generated.unlink()
        generated.write_bytes(TEMPLATE_FILES["index.html"])
        external_dir = self.root / "external-mods"
        external_dir.mkdir()
        (external_dir / "notes.txt").write_bytes(b"important")
        linked_dir = self.destination / "mods"
        linked_dir.symlink_to(external_dir, target_is_directory=True)
        self.assert_rebuild_refused_without_deleting()
        self.assertTrue(linked_dir.is_symlink())
        self.assertEqual((external_dir / "notes.txt").read_bytes(), b"important")

        linked_dir.unlink()
        marker = self.destination / BUILD_MARKER
        original = marker.read_bytes()
        safe_copy = self.root / "build-record.json"
        safe_copy.write_bytes(original)
        marker.unlink()
        marker.symlink_to(safe_copy)
        self.assert_rebuild_refused_without_deleting()
        self.assertTrue(marker.is_symlink())
        self.assertEqual(safe_copy.read_bytes(), original)

    def test_publish_keeps_unexpected_files_added_during_the_swap(self):
        self.build("build-1")
        real_replace = os.replace

        def replace(source, target):
            real_replace(source, target)
            if Path(source) == self.destination:
                (Path(target) / "late-user-notes.txt").write_bytes(b"added during swap")

        with mock.patch.object(game_build_module.os, "replace", side_effect=replace):
            report = self.build("build-2")
        backups = list(self.output.glob(f".{self.destination.name}.previous*"))
        self.assertEqual(len(backups), 1)
        self.assertEqual((backups[0] / "late-user-notes.txt").read_bytes(), b"added during swap")
        self.assertTrue(any("changed during the build and was kept" in msg for msg in report.warnings))
        self.assertEqual(self.load("game/game.json")["buildId"], "build-2")

    def test_refuses_an_unmarked_destination(self):
        self.destination.mkdir(parents=True)
        (self.destination / "keep.txt").write_text("mine", encoding="utf-8")
        with self.assertRaises(GameBuildError) as caught:
            self.build()
        self.assertEqual(caught.exception.code, "invalid_request")
        self.assertIn("not an Auvra build", caught.exception.message)
        self.assertEqual(sorted(p.name for p in self.destination.iterdir()), ["keep.txt"])
        self.assert_no_leftovers()

    def test_template_hash_mismatch_is_unsupported(self):
        (self.template / "assets/player.js").write_bytes(b"console.log('tampered');")
        with self.assertRaises(GameBuildError) as caught:
            self.build()
        self.assertEqual(caught.exception.code, "unsupported_capability")
        self.assertFalse(self.destination.exists())
        self.assert_no_leftovers()

    def test_missing_levels_or_startup_level_are_invalid_project(self):
        with self.assertRaises(GameBuildError) as caught:
            self.build(domains=project_domains(levels=[], objects=[]))
        self.assertEqual(caught.exception.code, "invalid_project")
        settings = [{"id": "game-settings", "settings": {"startupLevelId": "missing"}}]
        with self.assertRaises(GameBuildError) as caught:
            self.build(domains=project_domains(metadata=settings))
        self.assertEqual(caught.exception.code, "invalid_project")
        self.assertFalse(self.destination.exists())

    def test_locked_swap_rolls_back_to_previous_build(self):
        self.build("build-1")
        real_replace = os.replace
        calls = []

        def replace(source, target):
            calls.append((Path(source), Path(target)))
            if len(calls) == 2:
                raise PermissionError("locked")
            return real_replace(source, target)

        with mock.patch.object(game_build_module.os, "replace", side_effect=replace):
            with self.assertRaises(GameBuildError) as caught:
                self.build("build-2")
        self.assertEqual(caught.exception.code, "locking")
        self.assertEqual(self.load("game/game.json")["buildId"], "build-1")
        self.assert_no_leftovers()

    def test_a_build_without_prepared_models_is_the_sources_alone(self):
        report = self.build()
        self.assertNotIn("prepared", self.load("game/game.json"))
        self.assertEqual(report.prepared_models, 0)

    def test_prepared_models_go_beside_their_sources_as_ordinary_assets(self):
        prepared_id = "e" * 64
        report = self.build(
            prepared={"version": 1, "textures": "bc", "models": [{"source": MODEL_ID, "asset": prepared_id}]},
            read_prepared={prepared_id: b"glb-bytes"}.get,
        )
        manifest = self.load("game/game.json")
        self.assertEqual(manifest["schema"], 1)
        self.assertEqual(manifest["prepared"], {"version": 1, "textures": "bc", "models": [{"source": MODEL_ID, "asset": prepared_id}]})
        self.assertIn({"id": prepared_id, "file": f"{prepared_id}.glb", "mime": "model/gltf-binary", "size": 9,
                       "sha256": sha256(b"glb-bytes")}, manifest["assets"])
        self.assertIn(MODEL_ID, [asset["id"] for asset in manifest["assets"]])
        self.assertEqual((self.destination / "game/assets" / f"{prepared_id}.glb").read_bytes(), b"glb-bytes")
        self.assertIn(f"game/assets/{prepared_id}.glb", [item["path"] for item in self.load(BUILD_MARKER)["files"]])
        self.assertEqual((report.assets, report.prepared_models, report.warnings), (4, 1, ()))

    def test_a_prepared_model_shared_by_two_sources_is_written_once(self):
        prepared_id = "e" * 64
        self.build(
            prepared={"version": 1, "textures": "none", "models": [
                {"source": MODEL_ID, "asset": prepared_id}, {"source": TEXTURE_ID, "asset": prepared_id},
            ]},
            read_prepared={prepared_id: b"glb-bytes"}.get,
        )
        manifest = self.load("game/game.json")
        self.assertEqual([asset["id"] for asset in manifest["assets"]].count(prepared_id), 1)
        self.assertEqual(len(manifest["prepared"]["models"]), 2)
        self.assertEqual(manifest["prepared"]["textures"], "none")

    def test_preparation_never_fails_a_build(self):
        usable, unusable, unread = "e" * 64, "f" * 64, "9" * 64

        def read_prepared(asset):
            if asset == unusable:
                return None
            if asset == unread:
                raise OSError("gone")
            return b"glb-bytes"

        report = self.build(
            prepared={"version": 1, "textures": "bc", "models": [
                {"source": MODEL_ID, "asset": usable},
                {"source": TEXTURE_ID, "asset": unusable},
                {"source": HEIGHTFIELD_ID, "asset": unread},
                # A source the project no longer uses, and a name that cannot be a file.
                {"source": UNUSED_ID, "asset": "8" * 64},
                {"source": MODEL_ID, "asset": "../escape"},
            ]},
            read_prepared=read_prepared,
        )
        manifest = self.load("game/game.json")
        self.assertEqual(manifest["prepared"]["models"], [{"source": MODEL_ID, "asset": usable}])
        self.assertEqual(report.prepared_models, 1)
        self.assertEqual(len(report.warnings), 2)
        self.assertNotIn("8" * 64, [asset["id"] for asset in manifest["assets"]])
        self.assertFalse((self.output / "escape.glb").exists())
        # Nothing usable leaves the field out altogether.
        self.build("build-2", prepared={"version": 1, "textures": "bc", "models": [{"source": MODEL_ID, "asset": unusable}]}, read_prepared=read_prepared)
        self.assertNotIn("prepared", self.load("game/game.json"))

    def test_prepared_models_stream_into_the_build_in_bounded_chunks(self):
        prepared_id = "e" * 64
        model = bytes(range(256)) * 4096  # 1 MiB
        chunks = []

        def copy_prepared(asset, write):
            self.assertEqual(asset, prepared_id)
            for start in range(0, len(model), 64 * 1024):
                chunk = model[start:start + 64 * 1024]
                chunks.append(len(chunk))
                write(chunk)
            return len(model), sha256(model)

        report = self.build(
            prepared={"version": 1, "textures": "bc", "models": [{"source": MODEL_ID, "asset": prepared_id}]},
            copy_prepared=copy_prepared,
        )
        self.assertEqual(report.prepared_models, 1)
        self.assertEqual(max(chunks), 64 * 1024)
        self.assertEqual((self.destination / "game/assets" / f"{prepared_id}.glb").read_bytes(), model)
        self.assertIn({"id": prepared_id, "file": f"{prepared_id}.glb", "mime": "model/gltf-binary",
                       "size": len(model), "sha256": sha256(model)}, self.load("game/game.json")["assets"])

    def test_a_prepared_model_that_fails_its_check_leaves_no_copy_and_the_source_is_used(self):
        corrupt, lying, too_big = "e" * 64, "f" * 64, "9" * 64

        def copy_prepared(asset, write):
            write(b"half a model")
            if asset == corrupt:
                return None  # the store found it damaged part way through
            if asset == lying:
                return 12, "0" * 64  # says a digest the bytes do not have
            write(b"x" * (game_build_module._CHUNK + 1))
            return 0, "0" * 64

        report = self.build(
            prepared={"version": 1, "textures": "bc", "models": [
                {"source": MODEL_ID, "asset": corrupt},
                {"source": TEXTURE_ID, "asset": lying},
                {"source": HEIGHTFIELD_ID, "asset": too_big},
            ]},
            copy_prepared=copy_prepared,
        )
        self.assertEqual(report.prepared_models, 0)
        self.assertEqual(len(report.warnings), 3)
        self.assertNotIn("prepared", self.load("game/game.json"))
        for asset in (corrupt, lying, too_big):
            self.assertFalse((self.destination / "game/assets" / f"{asset}.glb").exists())

    def test_a_failure_writing_the_build_still_fails_it(self):
        def copy_prepared(asset, write):
            raise OSError("disk full")

        with self.assertRaises(GameBuildError):
            self.build(prepared={"version": 1, "textures": "bc", "models": [{"source": MODEL_ID, "asset": "e" * 64}]},
                       copy_prepared=copy_prepared)
        self.assertFalse(self.destination.exists())

    def test_a_build_interrupted_between_the_renames_is_put_back_by_the_next_one(self):
        self.build("build-1")
        real_replace = os.replace

        class Crash(BaseException):
            pass

        def replace(source, target):
            # The process dies after moving the previous build aside, before publishing.
            if Path(source).name.startswith(f".{self.destination.name}.staging-"):
                raise Crash()
            return real_replace(source, target)

        with mock.patch.object(game_build_module.os, "replace", side_effect=replace):
            with self.assertRaises(Crash):
                self.build("build-2")
        aside = self.output / f".{self.destination.name}.previous"
        self.assertFalse(self.destination.exists())
        self.assertTrue(aside.is_dir())

        # The next build finds it under its one known name and puts it back first.
        self.assertEqual(game_build_module.recover_interrupted_publish(self.destination),
                         ["an earlier build was interrupted; the previous build was put back first"])
        self.assertEqual(self.load("game/game.json")["buildId"], "build-1")
        self.assertFalse(aside.exists())
        report = self.build("build-3")
        self.assertEqual(self.load("game/game.json")["buildId"], "build-3")
        self.assertEqual(report.warnings, ())

    def test_a_build_puts_back_the_previous_build_itself_and_clears_one_left_after_publishing(self):
        self.build("build-1")
        aside = self.output / f".{self.destination.name}.previous"
        os.replace(self.destination, aside)
        report = self.build("build-2")
        self.assertIn("an earlier build was interrupted; the previous build was put back first", report.warnings)
        self.assertEqual(self.load("game/game.json")["buildId"], "build-2")
        self.assertFalse(aside.exists())

        # Published, but the old build's removal was cut short: the next build clears it.
        self.build("build-3")
        leftover = self.output / f".{self.destination.name}.previous"
        shutil.copytree(self.destination, leftover)
        self.build("build-4")
        self.assertFalse(leftover.exists())
        self.assertEqual(self.load("game/game.json")["buildId"], "build-4")

    def test_recovery_leaves_alone_a_folder_aside_that_is_not_an_unmodified_build(self):
        self.build("build-1")
        aside = self.output / f".{self.destination.name}.previous"
        aside.mkdir()
        (aside / "mine.txt").write_text("user file", encoding="utf-8")
        self.build("build-2")
        self.assertEqual((aside / "mine.txt").read_text(encoding="utf-8"), "user file")
        self.assertEqual(self.load("game/game.json")["buildId"], "build-2")


if __name__ == "__main__":
    unittest.main()


class CookedPicturesBuildTests(unittest.TestCase):
    def test_a_game_that_always_cooks_ships_its_texture_graphs_without_their_baked_pictures(self) -> None:
        from Auvra.project.game_build import without_baked_pictures

        graph = {"nodes": [], "links": []}
        content = {
            "materials": [
                {"id": "crate", "name": "Crate", "pictures": {"baseColor": "baked-colour", "orm": "baked-orm"}, "textureIds": ["baked-colour", "baked-orm"],
                 "textureGraph": {"graph": graph, "baked": {"textures": {"baseColor": "baked-colour", "orm": "baked-orm"}}}},
                {"id": "mask", "name": "Mask", "textureGraph": {"graph": graph, "library": True, "baked": {"textures": {"baseColor": "library-picture"}}}},
            ],
            "models": [{"id": "barrel", "materialOverrides": {"Body": {"mapTextureId": "baked-orm"}}}],
            "textures": [{"id": "baked-colour"}, {"id": "baked-orm"}, {"id": "library-picture"}, {"id": "other"}],
        }
        kept = without_baked_pictures(content)
        # The colour only the graph makes goes; the packed picture a model also wears, a library graph's and others stay.
        self.assertEqual([item["id"] for item in kept["textures"]], ["baked-orm", "library-picture", "other"])
        self.assertIs(without_baked_pictures({"materials": [], "textures": [{"id": "x"}]})["textures"][0]["id"], "x")


    def test_optional_baked_mirrors_never_hide_an_independent_model_texture(self) -> None:
        from Auvra.project.game_build import without_baked_pictures

        graph = {"nodes": [], "links": []}
        for mirrors in (
            {},
            {"pictures": {"baseColor": "shared-image"}},
            {"textureIds": ["shared-image"]},
            {"pictures": {"baseColor": "shared-image"}, "textureIds": ["shared-image"]},
        ):
            with self.subTest(mirrors=mirrors):
                content = {
                    "materials": [{"id": "generator", **mirrors,
                                   "textureGraph": {"graph": graph, "baked": {"textures": {"baseColor": "shared-image"}}}}],
                    "models": [{"id": "body", "materialOverrides": {"Body": {"mapTextureId": "shared-image"}}}],
                    "textures": [{"id": "shared-image", "assetId": TEXTURE_ID}],
                }
                kept = without_baked_pictures(content)
                self.assertEqual([item["id"] for item in kept["textures"]], ["shared-image"])
                self.assertEqual(game_build_module._referenced_asset_ids(kept), {TEXTURE_ID})

                # With only the generator's *actual* internal references, the
                # standalone build can regenerate the picture rather than ship it.
                self.assertEqual(without_baked_pictures({**content, "models": []})["textures"], [])

    def test_shared_baked_channels_and_graph_consumers_are_counted_exactly(self) -> None:
        from Auvra.project.game_build import without_baked_pictures

        material = {
            "id": "generator",
            "pictures": {"baseColor": "shared-image", "normal": "shared-image"},
            "textureIds": ["shared-image", "shared-image"],
            "textureGraph": {
                "graph": {"nodes": [], "links": []},
                "baked": {"textures": {"baseColor": "shared-image", "normal": "shared-image"}},
            },
        }
        content = {"materials": [material], "textures": [{"id": "shared-image", "assetId": TEXTURE_ID}]}
        self.assertEqual(without_baked_pictures(content)["textures"], [])

        # A graph input or a distinct picture slot is not an output mirror.
        graph_input = {
            **material, "textureGraph": {
                **material["textureGraph"],
                "graph": {"nodes": [{"type": "picture", "params": {"textureId": "shared-image"}}], "links": []},
            },
        }
        kept = without_baked_pictures({**content, "materials": [graph_input]})
        self.assertEqual([item["id"] for item in kept["textures"]], ["shared-image"])
        self.assertEqual(game_build_module._referenced_asset_ids(kept), {TEXTURE_ID})

        another_slot = {**material, "pictures": {**material["pictures"], "height": "shared-image"}}
        self.assertEqual([item["id"] for item in without_baked_pictures(
            {**content, "materials": [another_slot]}
        )["textures"]], ["shared-image"])

    def test_a_paint_stack_reference_keeps_applied_input_pictures_in_always_cook_builds(self) -> None:
        from Auvra.project.game_build import without_baked_pictures

        source = {
            "id": "paint-source", "pictures": {"baseColor": "paint-colour"},
            # A legacy document might not have a textureIds list, so mention counts alone cannot guard the applied map.
            "paint": {"modelId": "model", "layers": [{"id": "layer", "kind": "fill"}],
                      "applied": {"textures": {"baseColor": "paint-colour"}, "at": 1}},
            "textureGraph": {"graph": {"nodes": []}, "baked": {"textures": {"baseColor": "paint-colour"}}},
        }
        unrelated = {
            "id": "unused", "pictures": {"baseColor": "unused-colour"}, "textureIds": ["unused-colour"],
            "textureGraph": {"graph": {"nodes": []}, "baked": {"textures": {"baseColor": "unused-colour"}}},
        }

        def build(consumer_node: dict) -> tuple[list[str], set[str]]:
            content = {
                "materials": [
                    source, unrelated,
                    {"id": "consumer", "textureGraph": {"graph": {"nodes": [consumer_node]}}},
                ],
                "textures": [
                    {"id": "paint-colour", "assetId": TEXTURE_ID},
                    {"id": "unused-colour", "assetId": UNUSED_ID},
                ],
            }
            packed = without_baked_pictures(content)
            return ([item["id"] for item in packed["textures"]],
                    game_build_module._referenced_asset_ids(packed))

        # A legacy source with no textureIds keeps its texture document AND its
        # asset file bytes in the manifest; logical IDs must never become asset hashes.
        # Image asset hashes, not logical texture document IDs, reach the game manifest.
        expected = (["paint-colour"], {TEXTURE_ID})
        self.assertEqual(build({"type": "subgraph", "params": {"graph": "paint:paint-source"}}), expected)
        self.assertEqual(build({"type": "iterate", "params": {"graph": "paint:paint-source"}}), expected)
        self.assertEqual(build({"type": "paintStack", "params": {"asset": "paint-source", "folder": ""}}), expected)
        # A folder has no bundled per-folder output yet; never substitute the whole applied picture.
        self.assertEqual(build({"type": "subgraph", "params": {"graph": "paint:paint-source:folder"}}), ([], set()))


