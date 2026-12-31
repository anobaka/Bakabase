"""Verify exact test partitioning, CI matrix alignment, and parallel slice execution."""

from contextlib import redirect_stderr, redirect_stdout
import io
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

import run_main_tests as runner


class MainTestRunnerTests(unittest.TestCase):
    def test_every_real_and_synthetic_fqn_matches_exactly_one_slice(self):
        all_specs = [spec for specs in runner.SLICES_BY_GROUP.values() for spec in specs]
        self.assertGreaterEqual(len(runner.GROUPS), 3)

        # Discover real test classes across Bakabase.Tests plus synthetic future names.
        candidates = [
            "Bakabase.Tests.BrandNewFeatureTests.Works",
            "Bakabase.Tests.DataSync.NewArea.NewSyncTests.Runs",
            "Bakabase.Tests.AcquisitionFutureTests.Recovers",
            "Bakabase.Tests.Artifacts.NewArtifactTests.Cleans",
            "Bakabase.Tests.Federation.NewReplicaTests.Syncs",
            "Bakabase.Tests.RemoteAccess.NewRelayTests.Connects",
            "Bakabase.Tests.CloudDownloads.NewProviderTests.Downloads",
            "Bakabase.Tests.WorkflowFutureTests.Executes",
        ]
        tests_dir = runner.ROOT / "src/tests/Bakabase.Tests"
        ns_pattern = re.compile(r"^\s*namespace\s+([\w.]+)", re.M)
        cls_pattern = re.compile(r"\bclass\s+(\w+)")
        for cs in tests_dir.rglob("*.cs"):
            text = cs.read_text(encoding="utf-8", errors="ignore")
            if "[TestClass" not in text:
                continue
            ns_match = ns_pattern.search(text)
            namespace = ns_match.group(1) if ns_match else "Bakabase.Tests"
            for cls_name in cls_pattern.findall(text):
                candidates.append(f"{namespace}.{cls_name}.SampleTestMethod")

        self.assertGreater(len(candidates), 200)
        for fqn in candidates:
            matched = [
                f"{spec.group}[{spec.index}]"
                for spec in all_specs
                if runner.matches_clauses(fqn, spec.clauses)
            ]
            self.assertEqual(1, len(matched), f"{fqn} matched {matched}")

        for spec in all_specs:
            self.assertNotIn("|", spec.filter_expression, "pure '&' filters avoid MSTest precedence traps")

    def test_ci_workflow_matrix_matches_runner_groups(self):
        workflow = (runner.ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        section = re.search(
            r"^  backend-main-shards:\s*\n(.*?)(?=^  [\w-]+:\s*\n|\Z)", workflow, re.M | re.S
        )
        self.assertIsNotNone(section)
        matrix_groups = re.findall(r"-\s*group:\s*([\w-]+)", section.group(1))
        self.assertEqual(list(runner.GROUPS), matrix_groups)

    def test_parallel_slices_isolate_temp_dirs_and_preserve_all_failures(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            dll = root / "Bakabase.Tests.dll"
            dll.touch()
            results_dir = root / "results"
            specs = runner.SLICES_BY_GROUP["data-sync"]
            barrier = threading.Barrier(2, timeout=5)
            lock = threading.Lock()
            active = 0
            peak = 0
            seen_tmpdirs = set()

            def fake(command, **kwargs):
                nonlocal active, peak
                env = kwargs["env"]
                out_dir = Path(command[command.index("--results-directory") + 1])
                with lock:
                    active += 1
                    peak = max(peak, active)
                    seen_tmpdirs.add(env["TMPDIR"])
                    first_wave = len(seen_tmpdirs) <= 2
                try:
                    if first_wave:
                        barrier.wait()
                    self.assertTrue(Path(env["TMPDIR"]).is_dir())
                    kwargs["stdout"].write(f"ran {out_dir.name}\n")
                    (out_dir / "slice.trx").write_text("<TestRun/>", encoding="utf-8")
                    fail = out_dir.name.startswith(("slice-0-", "slice-2-"))
                    return subprocess.CompletedProcess(command, 1 if fail else 0)
                finally:
                    with lock:
                        active -= 1

            out, err = io.StringIO(), io.StringIO()
            with patch.dict(runner.os.environ, {}, clear=False), \
                    patch.object(runner.subprocess, "run", side_effect=fake), \
                    redirect_stdout(out), redirect_stderr(err):
                runner.os.environ.pop("BAKABASE_SCRATCH_RUN_DIR", None)
                code = runner.run("data-sync", results_dir, dll=dll, workers=2)

            self.assertEqual(1, code)
            self.assertEqual(2, peak)
            self.assertEqual(len(specs), len(seen_tmpdirs), "each slice must get its own isolated TMPDIR")
            self.assertEqual(len(specs), len(list(results_dir.rglob("*.trx"))))
            self.assertIn("2 passed, 2 failed", out.getvalue())
            self.assertIn("Test slice failed: data-sync[0:", err.getvalue())
            self.assertIn("Test slice failed: data-sync[2:", err.getvalue())


if __name__ == "__main__":
    unittest.main()
