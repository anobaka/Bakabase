"""Exercise the release mirror without talking to GitHub."""

import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import mirror_updates as mirror


class MirrorTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def build(self, version, kinds=("Full",)):
        for rid in ("win-x64", "osx-arm64", "osx-x64"):
            folder = self.root / ("vpk-" + rid)
            folder.mkdir()
            channel = "beta" if "-" in version else rid.split("-")[0]
            suffix = "" if channel == "win" else "-" + channel
            entries = []
            for kind in kinds:
                name = f"Bakabase-{version}{suffix}-{kind.lower()}.nupkg"
                data = f"{rid}/{kind}".encode()
                (folder / name).write_bytes(data)
                entries.append(dict(PackageId="Bakabase", FileName=name, Version=version, Type=kind,
                                    Size=len(data), SHA256=hashlib.sha256(data).hexdigest().upper()))
            (folder / f"releases.{channel}.json").write_text(json.dumps({"Assets": entries}))

    def collect(self, version):
        return mirror.collect(self.root, version, self.root / "mirror")

    def test_stable_package_names(self):
        self.build("2.4.0")
        self.assertEqual({p.name for p in self.collect("2.4.0")}, {
            "win-x64-Bakabase-2.4.0-full.nupkg",
            "osx-x64-Bakabase-2.4.0-osx-full.nupkg",
            "osx-arm64-Bakabase-2.4.0-osx-full.nupkg",
        })

    def test_beta_names_collide_without_the_platform(self):
        version = "2.5.0-beta.81"
        self.build(version, ("Full", "Delta"))
        files = self.collect(version)
        self.assertEqual(len(files), 6)
        for rid in mirror.PLATFORMS:
            for kind in ("Full", "Delta"):
                name = f"Bakabase-{version}-beta-{kind.lower()}.nupkg"
                copy = self.root / "mirror" / f"{rid}-{name}"
                self.assertIn(copy, files)
                self.assertEqual(copy.read_bytes(), f"{rid}/{kind}".encode())
                self.assertEqual(copy.read_bytes(), (self.root / ("vpk-" + rid) / name).read_bytes())

    def test_corrupt_or_incomplete_build_cannot_be_published(self):
        self.build("2.4.0")
        package = self.root / "vpk-win-x64/Bakabase-2.4.0-full.nupkg"
        package.write_bytes(b"x" * package.stat().st_size)
        with self.assertRaisesRegex(ValueError, "does not match"):
            self.collect("2.4.0")
        package.unlink()
        with self.assertRaises(FileNotFoundError):
            self.collect("2.4.0")

    def test_no_full_release(self):
        self.build("2.5.0-beta", ("Delta",))
        with self.assertRaisesRegex(ValueError, "Missing"):
            self.collect("2.5.0-beta")

    @patch("mirror_updates.subprocess.run")
    @patch("mirror_updates.release_assets")
    def test_retry_only_uploads_missing_packages_and_verifies_every_asset(self, assets, run):
        self.build("2.4.0")
        files = self.collect("2.4.0")
        remote = {p.name: dict(state="uploaded", size=size, digest=sha) for p, (size, sha) in files.items()}
        first, *rest = files
        assets.side_effect = [{first.name: remote[first.name]}, remote]
        mirror.publish(files, "anobaka/Bakabase", "v2.4.0")
        command = run.call_args_list[0].args[0]
        self.assertEqual(command[:3], ["gh", "release", "upload"])
        self.assertEqual(command[6:], list(map(str, rest)))
        self.assertEqual([c.args[0][-1] for c in run.call_args_list[1:]], [
            f"https://github.com/anobaka/Bakabase/releases/download/v2.4.0/{p.name}" for p in files
        ])
        run.reset_mock()
        remote[first.name]["digest"] = "sha256:wrong"
        assets.side_effect = [remote]
        with self.assertRaisesRegex(ValueError, "conflicting"):
            mirror.publish(files, "anobaka/Bakabase", "v2.4.0")
        run.assert_not_called()

    @patch("mirror_updates.subprocess.run")
    @patch("mirror_updates.release_assets")
    def test_timed_out_upload_retries_only_remaining_or_incomplete_packages(self, assets, run):
        self.build("2.4.0")
        files = self.collect("2.4.0")
        remote = {p.name: dict(state="uploaded", size=size, digest=sha) for p, (size, sha) in files.items()}
        first, second, third = list(files)
        assets.side_effect = [
            {},
            {
                first.name: remote[first.name],
                second.name: dict(state="starter", size=0, digest=None),
            },
            remote,
        ]
        upload_calls = []

        def side_effect(cmd, **kwargs):
            if cmd[:3] == ["gh", "release", "upload"]:
                upload_calls.append((cmd, kwargs))
                if len(upload_calls) == 1:
                    raise subprocess.TimeoutExpired(cmd, kwargs["timeout"])
            return subprocess.CompletedProcess(cmd, 0)

        run.side_effect = side_effect
        sleeps = []
        mirror.publish(files, "anobaka/Bakabase", "v2.4.0", timeout=120, attempts=3, backoff=2, sleep_fn=sleeps.append)

        self.assertEqual(2, len(upload_calls))
        self.assertEqual(120, upload_calls[0][1]["timeout"])
        self.assertNotIn("--clobber", upload_calls[0][0])
        self.assertIn("--clobber", upload_calls[1][0], "incomplete starter asset is clobbered on retry")
        self.assertNotIn(str(first), upload_calls[1][0], "already uploaded valid asset is not re-sent")
        self.assertIn(str(second), upload_calls[1][0])
        self.assertIn(str(third), upload_calls[1][0])
        self.assertEqual([2], sleeps)
