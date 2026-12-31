"""Verify bounded-timeout upload supervision, process-group termination, and retries."""

from contextlib import redirect_stderr, redirect_stdout
import io
from pathlib import Path
import re
import sys
import tempfile
import unittest

import oss_run


class OssRunTests(unittest.TestCase):
    def test_fast_command_succeeds_on_first_attempt_without_touching_checkpoint(self):
        with tempfile.TemporaryDirectory() as tmp:
            checkpoint = Path(tmp) / ".ossutil_checkpoint"
            checkpoint.mkdir()
            marker = checkpoint / "keep"
            marker.write_text("first-attempt")
            sleeps = []
            out, err = io.StringIO(), io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                code = oss_run.run_bounded(
                    [sys.executable, "-c", "pass"],
                    timeout=5.0,
                    attempts=3,
                    backoff=1.0,
                    checkpoint_dir=checkpoint,
                    label="test-ok",
                    sleep_fn=sleeps.append,
                )
            self.assertEqual(0, code)
            self.assertEqual([], sleeps)
            self.assertTrue(marker.is_file())
            self.assertIn("[test-ok] succeeded on attempt 1/3", out.getvalue())

    def test_stalled_process_is_killed_checkpoint_preserved_on_timeout_and_cleared_on_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            checkpoint = root / ".ossutil_checkpoint"
            checkpoint.mkdir()
            (checkpoint / "part1.cp").write_text("completed-chunk")
            state_file = root / "attempt.txt"

            script = (
                "import pathlib, sys, time\n"
                f"p = pathlib.Path({str(state_file)!r})\n"
                "n = int(p.read_text()) + 1 if p.exists() else 1\n"
                "p.write_text(str(n))\n"
                "if n == 1:\n"
                "    time.sleep(30)\n"
                "if n == 2:\n"
                "    assert pathlib.Path(" + repr(str(checkpoint / "part1.cp")) + ").is_file()\n"
                "    sys.exit(5)\n"
            )
            sleeps = []
            out, err = io.StringIO(), io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                code = oss_run.run_bounded(
                    [sys.executable, "-c", script],
                    timeout=0.25,
                    attempts=3,
                    backoff=0.5,
                    checkpoint_dir=checkpoint,
                    label="oss-upload",
                    sleep_fn=sleeps.append,
                )
            self.assertEqual(0, code)
            self.assertEqual("3", state_file.read_text())
            self.assertFalse(checkpoint.exists(), "non-zero error on attempt 2 clears stale checkpoint")
            self.assertEqual([0.5, 1.0], sleeps)
            self.assertIn("timed out", err.getvalue())
            self.assertIn("[oss-upload] succeeded on attempt 3/3", out.getvalue())

    def test_enrich_ossutil_injects_parallel_multipart_only_for_local_uploads(self):
        local_upload = ["./ossutil64", "cp", "-f", "dist/app.apk", "oss://anobaka-public/app.apk"]
        enriched = oss_run.enrich_ossutil_command(local_upload)
        self.assertIn("--bigfile-threshold=1048576", enriched)
        self.assertIn("--parallel=16", enriched)
        # Server-side oss:// -> oss:// copy and non-ossutil commands stay untouched
        oss_copy = ["./ossutil64", "cp", "-f", "oss://b/a", "oss://b/c"]
        self.assertEqual(oss_copy, oss_run.enrich_ossutil_command(oss_copy))
        gh_cmd = ["gh", "release", "upload", "v1.0.0", "app.apk"]
        self.assertEqual(gh_cmd, oss_run.enrich_ossutil_command(gh_cmd))

    def test_exhausted_timeouts_return_124(self):
        sleeps = []
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = oss_run.run_bounded(
                [sys.executable, "-c", "import time; time.sleep(30)"],
                timeout=0.15,
                attempts=2,
                backoff=0.25,
                checkpoint_dir=None,
                label="always-stalls",
                sleep_fn=sleeps.append,
            )
        self.assertEqual(124, code)
        self.assertEqual([0.25], sleeps)
        self.assertIn("on final attempt 2/2", err.getvalue())

    def test_single_attempt_probe_returns_exit_code_immediately(self):
        sleeps = []
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = oss_run.run_bounded(
                [sys.executable, "-c", "import sys; sys.exit(7)"],
                timeout=5.0,
                attempts=1,
                backoff=1.0,
                checkpoint_dir=None,
                label="server-side-copy",
                sleep_fn=sleeps.append,
            )
        self.assertEqual(7, code)
        self.assertEqual([], sleeps)
        self.assertIn("failed with exit code 7 on final attempt 1/1", err.getvalue())

    def test_release_and_deploy_workflows_enforce_job_timeouts_and_bounded_oss_uploads(self):
        workflows_dir = Path(__file__).resolve().parents[1] / "workflows"
        guarded = (
            "deploy.yml",
            "_build.yml",
            "_release.yml",
            "_deploy.yml",
            "_cdn_refresh.yml",
            "_mobile_build.yml",
            "_mobile_distribute.yml",
            "mobile-ci.yml",
            "mobile-release.yml",
            "mobile-dev-build.yml",
        )
        for name in guarded:
            text = (workflows_dir / name).read_text(encoding="utf-8")
            with self.subTest(workflow=name):
                # Every direct runner job (having runs-on:) must specify timeout-minutes.
                jobs_section = text.split("\njobs:\n", 1)[1]
                job_blocks = re.findall(
                    r"^  ([\w-]+):\s*\n(.*?)(?=^  [\w-]+:\s*\n|\Z)",
                    jobs_section,
                    re.M | re.S,
                )
                self.assertTrue(job_blocks)
                for job_name, body in job_blocks:
                    if re.search(r"^\s{4}runs-on:", body, re.M):
                        self.assertRegex(
                            body,
                            re.compile(r"^\s{4}timeout-minutes:\s*\d+", re.M),
                            f"{name} job '{job_name}' is missing explicit timeout-minutes",
                        )
                # Every ossutil64 cp invocation must go through oss_run.py.
                for line in text.splitlines():
                    stripped = line.strip()
                    if stripped.startswith("#"):
                        continue
                    if "./ossutil64 cp" in stripped:
                        self.assertIn(
                            "-- ./ossutil64 cp",
                            stripped,
                            f"{name} invokes './ossutil64 cp' without oss_run.py: {stripped}",
                        )


if __name__ == "__main__":
    unittest.main()
