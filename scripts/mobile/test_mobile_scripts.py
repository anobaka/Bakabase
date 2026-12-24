import struct
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_mobile_manifest
import generate_qr_png
import sync_mobile_release


class GenerateQrPngTests(unittest.TestCase):
    def test_encodes_and_writes_valid_png_across_versions(self):
        samples = [
            "https://bakabase.com",
            "https://cdn-public.anobaka.com/app/bakabase-mobile/archives/2.0.0/bakabase-mobile-2.0.0-android-arm64-v8a.apk",
            "https://cdn-public.anobaka.com/app/bakabase-mobile/archives/2.10.3-beta.12/bakabase-mobile-2.10.3-beta.12-android-arm64-v8a.apk?extra=1234567890",
        ]
        for text in samples:
            matrix = generate_qr_png.encode_qr(text)
            size = len(matrix)
            self.assertEqual((size - 17) % 4, 0)
            self.assertTrue(all(len(row) == size for row in matrix))
            # Top-left finder pattern 7x7 outer dark ring
            for i in range(7):
                self.assertEqual(matrix[0][i], 1)
                self.assertEqual(matrix[6][i], 1)
                self.assertEqual(matrix[i][0], 1)
                self.assertEqual(matrix[i][6], 1)
            # Fixed dark module at (size - 8, 8)
            self.assertEqual(matrix[size - 8][8], 1)

            # For version >= 7, alignment patterns on row 6 / col 6 must be placed
            # (not skipped due to overlapping the timing pattern).
            if size >= 45:
                mid = (size - 13) // 2 + 6
                self.assertEqual(matrix[6][mid], 1)
                self.assertEqual(matrix[mid][6], 1)
                self.assertEqual(matrix[6 - 1][mid], 0)
                self.assertEqual(matrix[6 - 2][mid], 1)
                self.assertEqual(matrix[mid][6 - 1], 0)
                self.assertEqual(matrix[mid][6 - 2], 1)

            png = generate_qr_png.render_png(matrix, scale=6, border=4)
            self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertIn(b"IHDR", png[:24])
            self.assertTrue(png.endswith(b"IEND\xaeB`\x82"))
            width, height = struct.unpack(">II", png[16:24])
            self.assertEqual(width, (size + 8) * 6)
            self.assertEqual(height, width)


class BuildMobileManifestTests(unittest.TestCase):
    def test_prefers_canonical_mobile_tag_for_same_version_and_ignores_qr_png(self):
        apk_name = "bakabase-mobile-2.0.0-android-arm64-v8a.apk"
        qr_name = "bakabase-mobile-2.0.0-android-arm64-qr.png"
        desktop_rel = {
            "tag_name": "v2.5.0-beta.145",
            "draft": False,
            "published_at": "2026-12-24T09:00:00Z",
            "html_url": "https://github.com/anobaka/Bakabase/releases/tag/v2.5.0-beta.145",
            "assets": [
                {
                    "name": apk_name,
                    "size": 43400469,
                    "browser_download_url": f"https://github.com/anobaka/Bakabase/releases/download/v2.5.0-beta.145/{apk_name}",
                },
                {
                    "name": qr_name,
                    "size": 1500,
                    "browser_download_url": f"https://github.com/anobaka/Bakabase/releases/download/v2.5.0-beta.145/{qr_name}",
                },
            ],
        }
        canonical_rel = {
            "tag_name": "mobile-v2.0.0",
            "draft": False,
            "published_at": "2026-12-24T08:00:00Z",
            "html_url": "https://github.com/anobaka/Bakabase/releases/tag/mobile-v2.0.0",
            "assets": [
                {
                    "name": apk_name,
                    "size": 43400469,
                    "browser_download_url": f"https://github.com/anobaka/Bakabase/releases/download/mobile-v2.0.0/{apk_name}",
                },
                {
                    "name": qr_name,
                    "size": 1500,
                    "browser_download_url": f"https://github.com/anobaka/Bakabase/releases/download/mobile-v2.0.0/{qr_name}",
                },
            ],
        }
        manifest = build_mobile_manifest.build_manifest([desktop_rel, canonical_rel])
        self.assertIsNotNone(manifest)
        self.assertEqual(manifest["version"], "2.0.0")
        self.assertEqual(manifest["releaseUrl"], "https://github.com/anobaka/Bakabase/releases/tag/mobile-v2.0.0")
        self.assertEqual(len(manifest["files"]), 1)
        self.assertEqual(
            manifest["files"][0]["githubUrl"],
            f"https://github.com/anobaka/Bakabase/releases/download/mobile-v2.0.0/{apk_name}",
        )


class SyncMobileReleaseTests(unittest.TestCase):
    def test_compose_notes_includes_qr_and_both_mirrors(self):
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp)
            apk = dist / "bakabase-mobile-2.0.0-android-arm64-v8a.apk"
            ipa = dist / "bakabase-mobile-2.0.0-ios-unsigned.ipa"
            apk.write_bytes(b"apk")
            ipa.write_bytes(b"ipa")
            qr = sync_mobile_release.generate_dist_qr(dist, "2.0.0")
            self.assertIsNotNone(qr)
            self.assertTrue(qr.is_file())

            notes = sync_mobile_release.compose_mobile_notes("anobaka/Bakabase", "2.0.0", [apk, ipa], qr_file=qr)
            self.assertIn(
                "https://github.com/anobaka/Bakabase/releases/download/mobile-v2.0.0/bakabase-mobile-2.0.0-android-arm64-qr.png",
                notes,
            )
            self.assertIn(
                "https://cdn-public.anobaka.com/app/bakabase-mobile/archives/2.0.0/bakabase-mobile-2.0.0-android-arm64-v8a.apk",
                notes,
            )

            desktop_section = sync_mobile_release.compose_desktop_mobile_section(
                "anobaka/Bakabase", "2.0.0", [apk, ipa], qr_file=qr
            )
            self.assertIn("bakabase-mobile-2.0.0-android-arm64-qr.png", desktop_section)
            self.assertIn("bakabase-mobile-2.0.0-ios-unsigned.ipa", desktop_section)

    def test_files_to_upload_skips_matching_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp)
            same = dist / "bakabase-mobile-2.0.0-android-arm64-v8a.apk"
            changed = dist / "bakabase-mobile-2.0.0-ios-unsigned.ipa"
            same.write_bytes(b"same-bytes")
            changed.write_bytes(b"new-bytes")
            existing = {
                same.name: {
                    "state": "uploaded",
                    "size": len(b"same-bytes"),
                    "digest": "sha256:" + sync_mobile_release.sha256_of(same),
                },
                changed.name: {
                    "state": "uploaded",
                    "size": len(b"old-bytes"),
                    "digest": "sha256:" + "0" * 64,
                },
            }
            pending = sync_mobile_release.files_to_upload([same, changed], existing)
            self.assertEqual(pending, [changed])

    def test_sync_creates_canonical_release_when_missing_and_verifies_urls(self):
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp)
            apk = dist / "bakabase-mobile-2.0.0-android-arm64-v8a.apk"
            apk.write_bytes(b"apk-data")

            calls = []

            def fake_run(cmd, **kwargs):
                calls.append(cmd)
                if cmd[:2] == ["gh", "api"]:
                    return mock.Mock(returncode=1, stdout="")
                return mock.Mock(returncode=0, stdout="")

            with mock.patch.object(sync_mobile_release.subprocess, "run", side_effect=fake_run):
                sync_mobile_release.sync_canonical_release("anobaka/Bakabase", "2.0.0", dist, target_commitish="abc123")

            create_cmd = next(c for c in calls if c[:3] == ["gh", "release", "create"])
            self.assertIn("mobile-v2.0.0", create_cmd)
            self.assertEqual(create_cmd[create_cmd.index("--title") + 1], "mobile-v2.0.0")
            self.assertIn("--latest=false", create_cmd)
            self.assertIn("--target", create_cmd)
            curl_urls = [c[-1] for c in calls if c[0] == "curl"]
            self.assertEqual(
                curl_urls,
                [
                    "https://github.com/anobaka/Bakabase/releases/download/mobile-v2.0.0/bakabase-mobile-2.0.0-android-arm64-v8a.apk",
                    "https://github.com/anobaka/Bakabase/releases/download/mobile-v2.0.0/bakabase-mobile-2.0.0-android-arm64-qr.png",
                ],
            )


if __name__ == "__main__":
    unittest.main()
