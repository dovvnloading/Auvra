"""Models prepared for game builds, kept per user and shared across projects.

The editor prepares a model once, in a worker, and uploads the result here
before it asks for a build; each build copies what it names into its game pack.
A prepared model is named by a key made from its source asset and what was baked
into it, so nothing here belongs to a project and nothing is ever exported with
one.  Losing a file only means the next build prepares that model again.
"""

from __future__ import annotations

import hashlib
import logging
import os
from pathlib import Path
import re
import threading
from typing import Callable, Iterable

from Auvra.diagnostics import trace_public_class

from .assets import AssetUpload


_LOG = logging.getLogger(__name__)

PREPARED_MODEL_MIME = "model/gltf-binary"
# Past this, what was used longest ago goes after a build.
DEFAULT_CAPACITY_BYTES = 16 * 1024**3
_KEY = re.compile(r"^[0-9a-f]{64}$")
_DIGEST_BYTES = hashlib.sha256().digest_size


@trace_public_class("prepared_models", concise=("available", "read", "copy"))
class PreparedModelStore:
    """Own atomic ``<key>.prepared`` records: model bytes followed by their binary SHA-256.

    Older ``<key>.glb`` / ``<key>.sha256`` pairs are still readable and trimmable.
    Only the raw model bytes leave the store, never the digest trailer.
    """

    def __init__(self, root: Path, *, capacity_bytes: int = DEFAULT_CAPACITY_BYTES) -> None:
        self._root = Path(root)
        self._capacity = capacity_bytes
        # Upload callbacks and builds may run on different threads. In particular,
        # do not evict a corrupt entry while another callback replaces it.
        self._lock = threading.Lock()

    def _model_path(self, key: str) -> Path:
        if not isinstance(key, str) or not _KEY.fullmatch(key):
            raise ValueError("prepared model key is invalid")
        return self._root / f"{key}.glb"

    def _find(self, key: str) -> Path | None:
        legacy = self._model_path(key)
        record = legacy.with_suffix(".prepared")
        if record.is_file():
            return record
        if legacy.is_file() and legacy.with_suffix(".sha256").is_file():
            return legacy
        return None

    def available(self, keys: Iterable[str]) -> list[str]:
        """The ``keys`` held here; each counts as just used, so it is not the next to go."""

        found: list[str] = []
        with self._lock:
            for key in keys:
                model = self._find(key)
                if model is not None:
                    try:
                        os.utime(model)
                    except FileNotFoundError:
                        continue
                    except OSError:
                        _LOG.debug("Could not update the prepared model cache timestamp")
                    found.append(key)
        return found

    def ingest(self, key: str, upload: AssetUpload) -> None:
        """Publish a finished upload and its digest together with one atomic replacement."""

        legacy = self._model_path(key)
        record = legacy.with_suffix(".prepared")
        if not _KEY.fullmatch(upload.sha256):
            raise ValueError("prepared model digest is invalid")
        with self._lock:
            self._root.mkdir(parents=True, exist_ok=True)
            # The transfer registry owns this private staged upload and cleans it
            # on failure. Append the digest in place: no second model-sized copy.
            with upload.path.open("r+b") as stream:
                if stream.seek(0, os.SEEK_END) != upload.size:
                    raise ValueError("prepared model upload size changed")
                stream.write(bytes.fromhex(upload.sha256))
                stream.flush()
                os.fsync(stream.fileno())
            # Until this succeeds, neither the previous record nor its legacy
            # pair has been touched. A process interruption exposes old or new,
            # never bytes paired with the other generation's digest.
            os.replace(upload.path, record)
            self._delete(legacy)

    def read(self, key: str) -> bytes | None:
        """A model's bytes; None when missing or corrupt, then delete the corrupt entry."""

        with self._lock:
            model = self._find(key)
            if model is None:
                return None
            try:
                if model.suffix == ".prepared":
                    with model.open("rb") as stream:
                        size = stream.seek(-_DIGEST_BYTES, os.SEEK_END)
                        expected = stream.read(_DIGEST_BYTES).hex()
                        stream.seek(0)
                        data = stream.read(size)
                    if len(data) != size:
                        raise ValueError("prepared model record was truncated")
                else:
                    expected = model.with_suffix(".sha256").read_text(encoding="ascii").strip()
                    data = model.read_bytes()
            except (OSError, ValueError):
                self._delete(model)
                return None
            if hashlib.sha256(data).hexdigest() != expected:
                self._delete(model)
                return None
            return data

    def copy(self, key: str, write: Callable[[bytes], object], *, chunk_size: int = 1024 * 1024) -> tuple[int, str] | None:
        """Stream a model's bytes into ``write`` in bounded chunks; returns its (size, SHA-256 hex).

        None when the model is missing or corrupt; a corrupt entry is deleted. The caller discards
        what it was given then. An error raised by ``write`` passes through and leaves the entry.
        """

        with self._lock:
            model = self._find(key)
            if model is None:
                return None
            digest = hashlib.sha256()
            copied = 0
            corrupt = False
            expected = ""
            try:
                stream = model.open("rb")
            except OSError:
                self._delete(model)
                return None
            with stream:
                try:
                    if model.suffix == ".prepared":
                        size = stream.seek(-_DIGEST_BYTES, os.SEEK_END)
                        expected = stream.read(_DIGEST_BYTES).hex()
                        stream.seek(0)
                    else:
                        size = os.fstat(stream.fileno()).st_size
                        expected = model.with_suffix(".sha256").read_text(encoding="ascii").strip()
                except (OSError, ValueError):
                    corrupt = True
                    size = 0
                while not corrupt and copied < size:
                    try:
                        chunk = stream.read(min(chunk_size, size - copied))
                    except OSError:
                        corrupt = True
                        break
                    if not chunk:
                        corrupt = True
                        break
                    digest.update(chunk)
                    write(chunk)
                    copied += len(chunk)
            # Deleted only once closed: Windows will not remove an open file.
            if corrupt or digest.hexdigest() != expected:
                self._delete(model)
                return None
            return copied, expected

    def trim(self, keep: Iterable[str] = ()) -> None:
        """Deletes what was used longest ago until the folder fits, never the models in ``keep``."""

        kept = set(keep)
        entries: list[tuple[float, int, Path]] = []
        total = 0
        with self._lock:
            try:
                for pattern in ("*.prepared", "*.glb"):
                    for path in self._root.glob(pattern):
                        if not _KEY.fullmatch(path.stem):
                            continue
                        try:
                            stat = path.stat()
                        except FileNotFoundError:
                            continue
                        total += stat.st_size
                        if path.stem not in kept:
                            entries.append((stat.st_mtime, stat.st_size, path))
            except OSError:
                return
            for _used, size, path in sorted(entries):
                if total <= self._capacity:
                    return
                if self._delete(path):
                    total -= size

    def _delete(self, model: Path) -> bool:
        """Return whether the model bytes were removed or already absent."""
        try:
            model.unlink(missing_ok=True)
        except OSError:
            _LOG.warning("Could not remove a prepared model cache file")
            return False
        if model.suffix == ".glb":
            try:
                model.with_suffix(".sha256").unlink(missing_ok=True)
            except OSError:
                _LOG.warning("Could not remove a prepared model cache file")
        return True
