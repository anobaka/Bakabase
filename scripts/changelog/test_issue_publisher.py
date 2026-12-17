"""Contract tests for the issue publisher. No network access or device data."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import issue_publisher as publisher
import mirror_highlights as mirror

VERSION = "2.5.0-beta.9"
OLDER = "2.5.0-beta.7"
UPSTREAM = "2.5.0-beta.6"
REVISION = "f" * 40
PNG = b"\x89PNG\r\n\x1a\nfixture"
URL = "http://localhost/releases/"


def entry(version=VERSION, issue=1):
    return dict(version=version, date="2026-12-17", channel="beta", title=["标题", "Title"],
                short=["简介", "Brief"], intro=["说明", "Description"],
                changes=[[issue, "改动", "Change", "说明", "Details"]])


class IssuePublisherTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.args = SimpleNamespace(feed=self.root / "public/releases", state=self.root / "private.json",
                                    read_back=URL, publish=True, adopt_manifest=None)
        self.catalog = {VERSION: {"revision": REVISION}, OLDER: {"revision": "b" * 40}}
        self.manifest = self.args.feed / "changelogs/site" / mirror.MANIFEST

    def publish(self, *rows, coverage=(OLDER, VERSION)):
        def read(url, size):
            self.assertTrue(url.startswith(URL))
            return (self.args.feed / url[len(URL):]).read_bytes()
        with patch.object(mirror, "fetch", side_effect=read):
            return publisher.reconcile(self.args, self.catalog, {r["version"]: r for r in rows},
                                       set(coverage), {})

    def test_private_proof_and_late_mapping(self):
        self.args.publish = False
        self.assertEqual(self.publish(entry())["matched"], 1)
        self.assertFalse(self.manifest.exists())
        self.assertFalse(self.args.state.exists())
        self.args.publish = True
        self.publish(entry())
        self.assertNotIn(REVISION, self.manifest.read_text())
        self.assertIn(REVISION, self.args.state.read_text())
        mapped = dict(entry(), publicVersion=UPSTREAM, revision="a" * 40)
        self.assertEqual(self.publish(mapped)["changed"], 1)
        self.assertEqual(self.publish(entry())["changed"], 0)
        self.assertEqual(json.loads(self.manifest.read_text()), [mapped])
        with self.assertRaises(ValueError):
            self.publish(dict(mapped, revision="d" * 40))
        self.catalog[VERSION]["revision"] = "c" * 40
        with self.assertRaises(ValueError):
            self.publish(entry())

    def test_migration_requires_review_and_reassignment_evidence(self):
        original = json.dumps([entry()]).encode()
        mirror.atomic(self.manifest, original)
        with self.assertRaises(ValueError):
            self.publish(entry())
        self.args.adopt_manifest = "1" * 64
        with self.assertRaises(ValueError):
            self.publish(entry(OLDER))
        self.args.adopt_manifest = publisher.digest(original)
        self.args.publish = False
        self.assertEqual(self.publish(entry(OLDER), coverage=[OLDER])["reassigned"], [])
        self.assertEqual(self.publish(entry(OLDER, 2))["reassigned"], [])
        self.args.publish = True
        self.assertEqual(self.publish(entry(OLDER))["reassigned"], [VERSION])
        self.assertEqual(json.loads(self.manifest.read_text()), [entry(OLDER)])
        with self.assertRaises(ValueError):
            self.publish(entry())

    def test_preserve_omitted_history_and_refuse_edits(self):
        self.publish(entry(), entry(OLDER, 2))
        self.publish(entry())
        self.assertEqual(len(json.loads(self.manifest.read_text())), 2)
        mirror.atomic(self.manifest, json.dumps([entry(OLDER, 3), entry()]).encode())
        with self.assertRaises(ValueError):
            self.publish(entry())

    def test_rollback_on_receipt_failure(self):
        write = mirror.atomic
        def fail_on_receipt(path, data):
            if path == self.args.state:
                raise OSError("No space")
            write(path, data)
        self.publish(entry())
        before = self.manifest.read_bytes()
        with patch.object(mirror, "atomic", side_effect=fail_on_receipt), self.assertRaises(OSError):
            self.publish(entry(issue=2))
        self.assertEqual(self.manifest.read_bytes(), before)
        self.assertEqual(self.publish(entry())["changed"], 0)

    def test_read_committed_images_without_executing_checkout_code(self):
        def git(*args):
            subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True)
        git("init", "-q")
        image = self.root / "assets/changelog.png"
        mirror.atomic(image, PNG)
        git("add", "assets")
        git("-c", "user.name=fixture", "-c", "user.email=test@example.org", "commit", "-qm", "image")
        source = publisher.Materials(self.root, "HEAD")
        image.write_bytes(b"uncommitted")
        data = source.images({VERSION: dict(entry(), demo="changelog")})
        self.assertEqual(data["assets/changelog.png"], PNG)
        with self.assertRaises(ValueError):
            source.images({VERSION: dict(entry(), gallery=[["../bad.png", "图", "Bad"]])})

    def test_unavailable_website_does_not_block_local_generation(self):
        with patch.object(mirror, "fetch", side_effect=TimeoutError):
            self.assertEqual(publisher.public_links(None), {})
        with patch.object(mirror, "fetch", side_effect=AssertionError("Unexpected network")):
            self.args.offline = True
            self.args.node = "node"
            self.args.overrides = None
            self.args.assembler = self.root / "local.cjs"
            self.args.build_repo = self.root
            result = SimpleNamespace(stdout=json.dumps({"rows": [entry()], "coverage": [VERSION]}))
            source = SimpleNamespace(blob=lambda *args: b"{}")
            with patch.object(subprocess, "run", return_value=result):
                rows, coverage = publisher.assemble(self.args, source, self.catalog, {})
                self.assertEqual(rows, {VERSION: entry()})
                self.assertEqual(coverage, {VERSION})


if __name__ == "__main__":
    unittest.main()
