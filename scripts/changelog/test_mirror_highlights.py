"""Offline tests for self-hosted release note mirroring."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import mirror_highlights as mirror
from build_changelog_archive import build_index

UPSTREAM = "a" * 40
LOCAL = "d" * 40
PUBLIC = "3.0.0-beta.3"
PRIVATE = "3.0.0-beta.9"
PNG = b"\x89PNG\r\n\x1a\nfixture"
URL = "http://localhost/releases/changelogs/site/"


def record(version=PUBLIC, revision=UPSTREAM):
    return dict(version=version, tag="v" + version, revision=revision, prerelease=True)


def story(version=PUBLIC):
    return dict(version=version, date="2026-05-03", channel="beta", title=["标题", "Title"],
                short=["小标题", "Short"], intro=["简介", "Intro"], demo="changelog",
                changes=[[1, "第一", "First", "详情", "Detail"]])


def local(version=PRIVATE):
    return {version: dict(version=version, revision=LOCAL, channel="beta", privateInfo="private")}


def index(version=PRIVATE):
    return {"releases": [dict(version=version, prerelease=True, publishedAt="2026-05-04T15:00:00Z")]}


class ProvenanceTests(unittest.TestCase):
    def test_index_records_only_pinned_release_targets(self):
        rows = build_index([dict(tag_name="v3.0.0", target_commitish=UPSTREAM.upper()),
                            dict(tag_name="v3.0.1", target_commitish="main")])["releases"]
        self.assertEqual(rows[0]["revision"], UPSTREAM)
        self.assertNotIn("revision", rows[1])

    def test_exact_tag_or_published_revision_only(self):
        legacy = {"releases": [{"version": PUBLIC, "tag": "v" + PUBLIC, "prerelease": True}]}
        self.assertFalse(mirror.public_stories([story()], legacy, None))
        self.assertFalse(mirror.public_stories([story()], {"releases": []}, None))
        with patch.object(mirror, "git", return_value=UPSTREAM):
            self.assertIn(UPSTREAM, mirror.public_stories([story()], legacy, "checkout"))
            self.assertFalse(mirror.public_stories([dict(story(), revision=LOCAL)], legacy, "checkout"))
            self.assertFalse(mirror.public_stories([story()], {"releases": [record(revision=LOCAL)]}, "checkout"))
        rows = mirror.public_stories([story()], {"releases": [record()]}, None)
        self.assertIn(UPSTREAM, rows)
        dup = mirror.public_stories([story(), story(PRIVATE)], {"releases": [record(), record(PRIVATE)]}, None)
        self.assertIsNone(dup[UPSTREAM])

    def test_map_only_local_metadata_and_public_content(self):
        content = dict(story(), privateInfo="malformed upstream data", script="ignored")
        with patch.object(mirror, "git", return_value=f"{LOCAL} {'c' * 40} {UPSTREAM}"):
            rows = mirror.select(local(), index(), {UPSTREAM: content}, "checkout")
            self.assertEqual(rows[PRIVATE], dict(story(), date="2026-05-04", version=PRIVATE,
                                                 publicVersion=PUBLIC, revision=UPSTREAM))
            self.assertNotIn(LOCAL, json.dumps(rows))
            self.assertFalse(mirror.select(local("4.0.0-beta.1"), index("4.0.0-beta.1"),
                                           {UPSTREAM: content}, "checkout"))
            self.assertFalse(mirror.select(local(), index(), {UPSTREAM: None}, "checkout"))

    def test_unreleased_build_does_not_inherit_first_parent_or_same_version_number(self):
        for history in ("", LOCAL, f"{LOCAL} {UPSTREAM}", f"{LOCAL} {UPSTREAM} {'e' * 40}"):
            with patch.object(mirror, "git", return_value=history):
                self.assertFalse(mirror.select(local(PUBLIC), index(PUBLIC), {UPSTREAM: story()}, "checkout"))

    def test_reject_catalog_conflict_and_channel_mismatch(self):
        with self.assertRaises(ValueError):
            mirror.select({PRIVATE: dict(local()[PRIVATE], version=PUBLIC)}, index(), {}, "checkout")
        with self.assertRaises(ValueError):
            mirror.validate(dict(story(), channel="stable"))
        with self.assertRaises(ValueError):
            mirror.public_stories([story(), story()], {"releases": [record()]}, None)

    def test_local_git_resolver_reads_only_tags_and_exact_parents(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            def run(*args):
                return subprocess.check_output(["git", "-C", tmp, *args], text=True).strip()
            run("init", "-q")
            run("config", "user.name", "fixture")
            run("config", "user.email", "example@example.invalid")
            tree = run("write-tree")
            parent = run("commit-tree", tree, "-m", "base")
            second = run("commit-tree", tree, "-p", parent, "-m", "published")
            merge = run("commit-tree", tree, "-p", parent, "-p", second, "-m", "integrate")
            run("tag", "-a", "v" + PUBLIC, "-m", "published", second)
            legacy = {"releases": [{"version": PUBLIC, "tag": "v" + PUBLIC, "prerelease": True}]}
            upstream = mirror.public_stories([story()], legacy, repo)
            self.assertIn(second, upstream)
            for sha in (merge, second):
                builds = {PRIVATE: dict(local()[PRIVATE], revision=sha)}
                self.assertEqual(mirror.select(builds, index(), upstream, repo)[PRIVATE]["revision"], second)


class PublishTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve() / "site"
        self.manifest = self.root / mirror.MANIFEST
        self.file = "assets/changelog.png"
        self.photo = self.root / self.file
        self.rows = {PRIVATE: dict(story(PRIVATE), revision=UPSTREAM, publicVersion=PUBLIC)}

    def read_back(self, url, limit):
        self.assertTrue(url.startswith(URL))
        data = (self.root / url[len(URL):]).read_bytes()
        self.assertEqual(limit, len(data))
        return data

    def sync(self, publish=True):
        with patch.object(mirror, "fetch", side_effect=self.read_back):
            return mirror.mirror(self.root, self.rows, {self.file: PNG}, URL, publish)

    def test_atomic_order_dry_run_and_repair(self):
        self.assertEqual(self.sync(False), (1, 2))
        self.assertFalse(self.root.exists())
        with patch.object(mirror, "atomic", wraps=mirror.atomic) as calls:
            self.assertEqual(self.sync(), (1, 2))
            self.assertEqual([c.args[0] for c in calls.call_args_list], [self.photo, self.manifest])
        self.assertEqual(self.sync(), (1, 0))
        self.photo.unlink()
        self.assertEqual(self.sync(), (1, 1))
        self.rows[PRIVATE]["title"] = ["修订", "Edited"]
        self.assertEqual(self.sync(), (1, 1))

    def test_preserve_unmatched_versions_and_refuse_collisions(self):
        mirror.atomic(self.manifest, json.dumps([story()]).encode())
        self.sync()
        self.assertIn(story(), json.loads(self.manifest.read_bytes()))
        self.rows[PRIVATE]["revision"] = "c" * 40
        with self.assertRaises(ValueError):
            self.sync()
        self.assertNotIn("c" * 40, self.manifest.read_text())
        self.rows = {}
        self.assertEqual(self.sync(), (0, 0))
        self.assertTrue(self.manifest.is_file())

    def test_readback_failure_restores_prior_files(self):
        self.sync()
        old = self.manifest.read_bytes()
        self.rows[PRIVATE]["date"] = "2026-06-04"
        new_photo = PNG + b"updated"
        with patch.object(mirror, "fetch", side_effect=[new_photo, b"wrong response"]), self.assertRaises(ValueError):
            mirror.mirror(self.root, self.rows, {self.file: new_photo}, URL, True)
        self.assertEqual(self.photo.read_bytes(), PNG)
        self.assertEqual(self.manifest.read_bytes(), old)

    def test_reject_untrusted_media_before_publication(self):
        row = self.rows[PRIVATE]
        for path in ("../image.png", "A.jpg", "media.xml", "https://example.invalid/file.png", "a" * 97 + ".png"):
            with self.assertRaises(ValueError):
                mirror.assets(dict(row, gallery=[[path, "图", "Photo"]]))
        with self.assertRaises(ValueError):
            mirror.assets(dict(row, gallery=[["test.jpg", "图", "Photo"]] * 9))
        for invalid in (b"<svg/>", b"<html>", PNG + bytes(4 * mirror.MIB)):
            with patch.object(mirror, "fetch", return_value=invalid), self.assertRaises(ValueError):
                mirror.download_images(self.rows)
        with patch.object(mirror, "fetch", side_effect=TimeoutError), self.assertRaises(TimeoutError):
            mirror.download_images(self.rows)
        with patch.object(mirror, "fetch", return_value=PNG), patch.object(mirror, "MAX_MEDIA", 3), self.assertRaises(ValueError):
            mirror.download_images(self.rows)
        self.assertFalse(self.root.exists())

    def test_gallery_and_shared_images_download_once(self):
        item = dict(story(), gallery=[["detail.png", "细节", "Detail"]])
        with patch.object(mirror, "fetch", return_value=PNG) as fetch:
            files = mirror.download_images({PRIVATE: item, PUBLIC: item})
        self.assertEqual(set(files), {self.file, "imgs/v25/detail.png"})
        self.assertEqual(fetch.call_count, 2)

    def test_symlink_cannot_redirect_publication(self):
        self.root.mkdir()
        (self.root / "assets").symlink_to(self.root.parent, target_is_directory=True)
        with self.assertRaises(ValueError):
            self.sync()
        self.assertFalse((self.root.parent / "changelog.png").exists())


if __name__ == "__main__":
    unittest.main()
