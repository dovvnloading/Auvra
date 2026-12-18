from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
from pathlib import Path
import tempfile
import unittest
import unittest.mock

from Auvra.desktop.assets import AssetUpload
from Auvra.desktop.prepared_models import PreparedModelStore


KEY = "a" * 64
OTHER_KEY = "b" * 64
OLD = b"original prepared model"
NEW = b"replacement prepared model"


class PreparedModelPublicationTests(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.cache = self.root / "cache"
        self.store = PreparedModelStore(self.cache)
        self.upload_count = 0

    def upload(self, data: bytes) -> AssetUpload:
        self.upload_count += 1
        path = self.root / f"{self.upload_count}.upload"
        path.write_bytes(data)
        return AssetUpload(path, len(data), hashlib.sha256(data).hexdigest(), "model/gltf-binary")

    def legacy(self, key: str, data: bytes) -> Path:
        self.cache.mkdir(exist_ok=True)
        model = self.cache / f"{key}.glb"
        model.write_bytes(data)
        model.with_suffix(".sha256").write_text(hashlib.sha256(data).hexdigest(), encoding="ascii")
        return model

    def reopen(self) -> PreparedModelStore:
        return PreparedModelStore(self.cache)

    def test_failed_replacement_preserves_existing_record_after_reopen(self) -> None:
        self.store.ingest(KEY, self.upload(OLD))
        upload = self.upload(NEW)
        replace = os.replace

        def refuse_payload(source, destination):
            if Path(source) == upload.path:
                raise PermissionError("model is locked")
            return replace(source, destination)

        with unittest.mock.patch("Auvra.desktop.prepared_models.os.replace", side_effect=refuse_payload):
            with self.assertRaises(PermissionError):
                self.store.ingest(KEY, upload)
        reopened = self.reopen()
        self.assertEqual(reopened.available([KEY]), [KEY])
        self.assertEqual(reopened.read(KEY), OLD)
        # Retrying uses a fresh, registry-owned upload.
        reopened.ingest(KEY, self.upload(NEW))
        self.assertEqual(self.reopen().read(KEY), NEW)

    def test_failed_replacement_preserves_legacy_pair(self) -> None:
        model = self.legacy(KEY, OLD)
        digest = model.with_suffix(".sha256").read_bytes()
        upload = self.upload(NEW)
        replace = os.replace

        def refuse_payload(source, destination):
            if Path(source) == upload.path:
                raise OSError("publication interrupted")
            return replace(source, destination)

        with unittest.mock.patch("Auvra.desktop.prepared_models.os.replace", side_effect=refuse_payload):
            with self.assertRaises(OSError):
                self.store.ingest(KEY, upload)
        self.assertEqual(model.read_bytes(), OLD)
        self.assertEqual(model.with_suffix(".sha256").read_bytes(), digest)
        self.assertEqual(self.reopen().read(KEY), OLD)

    def test_interruption_at_commit_boundary_exposes_complete_generation(self) -> None:
        self.store.ingest(KEY, self.upload(OLD))
        replace = os.replace
        for committed, expected in ((False, OLD), (True, NEW)):
            with self.subTest(committed=committed):
                def interrupt(source, destination):
                    if committed:
                        replace(source, destination)
                    raise SystemExit("simulated process interruption")

                with unittest.mock.patch("Auvra.desktop.prepared_models.os.replace", side_effect=interrupt):
                    with self.assertRaises(SystemExit):
                        self.store.ingest(KEY, self.upload(NEW))
                self.assertEqual(self.reopen().read(KEY), expected)

    def test_failed_flush_never_publishes_staged_bytes(self) -> None:
        self.store.ingest(KEY, self.upload(OLD))
        with unittest.mock.patch("Auvra.desktop.prepared_models.os.fsync", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.store.ingest(KEY, self.upload(NEW))
        self.assertEqual(self.reopen().read(KEY), OLD)

    def test_failed_first_publication_leaves_no_visible_entry(self) -> None:
        with unittest.mock.patch("Auvra.desktop.prepared_models.os.replace", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.store.ingest(KEY, self.upload(NEW))
        reopened = self.reopen()
        self.assertEqual(reopened.available([KEY]), [])
        self.assertIsNone(reopened.read(KEY))

    def test_legacy_read_and_successful_upgrade_return_only_model_bytes(self) -> None:
        model = self.legacy(KEY, OLD)
        self.assertEqual(self.store.available([KEY]), [KEY])
        self.assertEqual(self.store.read(KEY), OLD)
        upload = self.upload(NEW)
        self.store.ingest(KEY, upload)
        self.assertFalse(upload.path.exists())
        self.assertFalse(model.exists())
        self.assertFalse(model.with_suffix(".sha256").exists())
        self.assertEqual(self.reopen().read(KEY), NEW)
        record = self.cache / f"{KEY}.prepared"
        self.assertEqual(record.read_bytes(), NEW + hashlib.sha256(NEW).digest())

    def copy(self, store: PreparedModelStore, key: str, chunk_size: int = 1024 * 1024):
        received: list[bytes] = []
        result = store.copy(key, received.append, chunk_size=chunk_size)
        return result, b"".join(received), [len(chunk) for chunk in received]

    def test_copy_streams_model_bytes_in_bounded_chunks_without_the_digest(self) -> None:
        model = bytes(range(256)) * 100
        self.store.ingest(KEY, self.upload(model))
        result, received, sizes = self.copy(self.reopen(), KEY, chunk_size=1000)
        self.assertEqual(result, (len(model), hashlib.sha256(model).hexdigest()))
        self.assertEqual(received, model)
        self.assertLessEqual(max(sizes), 1000)
        self.legacy(OTHER_KEY, OLD)
        self.assertEqual(self.copy(self.store, OTHER_KEY)[:2], ((len(OLD), hashlib.sha256(OLD).hexdigest()), OLD))

    def test_copy_of_a_missing_or_corrupt_model_is_none_and_the_corrupt_entry_goes(self) -> None:
        self.assertEqual(self.copy(self.store, KEY)[0], None)
        for damaged in (b"wrong" + hashlib.sha256(NEW).digest(), NEW + bytes(32), b"short"):
            with self.subTest(damaged=damaged):
                self.store.ingest(KEY, self.upload(NEW))
                record = self.cache / f"{KEY}.prepared"
                record.write_bytes(damaged)
                self.assertIsNone(self.copy(self.reopen(), KEY)[0])
                self.assertFalse(record.exists())

    def test_a_writer_failure_passes_through_and_keeps_the_entry(self) -> None:
        self.store.ingest(KEY, self.upload(NEW))

        def write(_chunk: bytes) -> None:
            raise OSError("build disk full")

        with self.assertRaises(OSError):
            self.store.copy(KEY, write)
        self.assertEqual(self.reopen().read(KEY), NEW)

    def test_corrupted_payload_digest_and_short_record_are_evicted(self) -> None:
        for damaged in (b"wrong" + hashlib.sha256(NEW).digest(), NEW + bytes(32), b"short"):
            with self.subTest(damaged=damaged):
                self.store.ingest(KEY, self.upload(NEW))
                record = self.cache / f"{KEY}.prepared"
                record.write_bytes(damaged)
                self.assertIsNone(self.reopen().read(KEY))
                self.assertFalse(record.exists())
                self.assertEqual(self.reopen().available([KEY]), [])

    def test_independent_store_writers_publish_whole_records(self) -> None:
        first, second = self.upload(OLD), self.upload(NEW)
        other = self.reopen()
        with ThreadPoolExecutor(max_workers=2) as executor:
            one = executor.submit(self.store.ingest, KEY, first)
            two = executor.submit(other.ingest, KEY, second)
            one.result()
            two.result()
        self.assertIn(self.reopen().read(KEY), (OLD, NEW))
        self.assertEqual(list(self.cache.glob("*.prepared")), [self.cache / f"{KEY}.prepared"])

    def test_trim_accounts_for_record_and_legacy_bytes_and_keeps_requested_key(self) -> None:
        legacy = self.legacy(KEY, OLD)
        self.store.ingest(OTHER_KEY, self.upload(NEW))
        record = self.cache / f"{OTHER_KEY}.prepared"
        os.utime(legacy, (1000, 1000))
        os.utime(record, (2000, 2000))
        store = PreparedModelStore(self.cache, capacity_bytes=record.stat().st_size)
        store.trim(keep=[OTHER_KEY])
        self.assertFalse(legacy.exists())
        self.assertFalse(legacy.with_suffix(".sha256").exists())
        self.assertEqual(store.read(OTHER_KEY), NEW)
        PreparedModelStore(self.cache, capacity_bytes=0).trim()
        self.assertFalse(record.exists())


if __name__ == "__main__":
    unittest.main()
