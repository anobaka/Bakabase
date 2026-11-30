"""Exercise scheduling and failure gates without invoking dotnet."""

from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

import run_module_tests as runner


class ModuleRunnerTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        (self.root / "Build.sln").touch()
        self.names = ["A.Tests", "B.Tests", "C.Tests", "D.Tests"]
        projects = []
        for name in ["App", *self.names]:
            project = self.root / name / f"{name}.csproj"
            project.parent.mkdir()
            project.touch()
            projects.append(str(project.relative_to(self.root)).replace("/", "\\"))
        self.solution_filter = self.root / "Modules.slnf"
        self.solution_filter.write_text(json.dumps({
            "solution": {"path": "Build.sln", "projects": projects},
        }), encoding="utf-8")
        self.results = self.root / "results"
        self.output = io.StringIO()
        self.errors = io.StringIO()

    def run_runner(self, fake, projects=None):
        with patch.object(runner.subprocess, "run", side_effect=fake), \
                redirect_stdout(self.output), redirect_stderr(self.errors):
            return runner.run(self.solution_filter, self.results, workers=2, project_names=projects)

    def test_failed_build_prevents_all_test_processes(self):
        stages = []

        def fake(command, **kwargs):
            stages.append(command[1])
            return subprocess.CompletedProcess(command, 9)

        self.assertEqual(1, self.run_runner(fake))
        self.assertEqual(["build"], stages)
        self.assertFalse(self.results.exists())

    def test_two_workers_finish_every_project_and_preserve_multiple_failures(self):
        lock = threading.Lock()
        first_pair = threading.Barrier(2, timeout=5)
        stages = []
        active = 0
        peak = 0
        launched = []
        commands = []

        def fake(command, **kwargs):
            nonlocal active, peak
            if command[1] != "test":
                stages.append(command[1])
                return subprocess.CompletedProcess(command, 0)
            name = Path(command[2]).stem
            with lock:
                self.assertEqual(["build"], stages)
                active += 1
                peak = max(peak, active)
                launched.append(name)
                commands.append(command)
                join_first_pair = len(launched) <= 2
            try:
                if join_first_pair:
                    first_pair.wait()
                kwargs["stdout"].write(f"output from {name}\n")
                directory = Path(command[command.index("--results-directory") + 1])
                (directory / "results.trx").write_text(f"<results>{name}</results>", encoding="utf-8")
                return subprocess.CompletedProcess(command, 1 if name in ("A.Tests", "C.Tests") else 0)
            finally:
                with lock:
                    active -= 1

        self.assertEqual(1, self.run_runner(fake))
        self.assertEqual(2, peak, "the runner must overlap test processes and never exceed the bound")
        self.assertCountEqual(self.names, launched, "one failure must not cancel pending projects")
        for command in commands:
            self.assertIn("--no-build", command)
            self.assertIn("--no-restore", command)
        for name in self.names:
            self.assertEqual(f"output from {name}\n", (self.results / name / "test.log").read_text())
            self.assertTrue((self.results / name / "results.trx").is_file())
        self.assertIn("2 passed, 2 failed", self.output.getvalue())
        self.assertIn("Test project failed: A.Tests", self.errors.getvalue())
        self.assertIn("Test project failed: C.Tests", self.errors.getvalue())

    def test_process_launch_failure_is_reported_and_other_projects_still_run(self):
        launched = []

        def fake(command, **kwargs):
            if command[1] == "test":
                name = Path(command[2]).stem
                launched.append(name)
                if name == "A.Tests":
                    raise OSError("unable to launch test process")
            return subprocess.CompletedProcess(command, 0)

        self.assertEqual(1, self.run_runner(fake))
        self.assertCountEqual(self.names, launched)
        self.assertIn("unable to launch test process", self.output.getvalue())
        self.assertIn("3 passed, 1 failed", self.output.getvalue())

    def test_success_requires_every_project_to_pass(self):
        self.assertEqual(0, self.run_runner(lambda command, **kwargs: subprocess.CompletedProcess(command, 0)))
        self.assertIn("4 passed, 0 failed", self.output.getvalue())
        self.assertEqual("", self.errors.getvalue())

    def test_partial_run_builds_only_selected_roots_and_only_runs_tests(self):
        for selected in (["App", "A.Tests"], ["App"], []):
            built = []
            tested = []

            def fake(command, **kwargs):
                if command[1] == "build":
                    manifest = json.loads(Path(command[2]).read_text())["solution"]
                    self.assertEqual(self.root / "Build.sln", Path(manifest["path"]))
                    built.extend(Path(path).stem for path in manifest["projects"])
                else:
                    tested.append(Path(command[2]).stem)
                return subprocess.CompletedProcess(command, 0)

            with self.subTest(selected=selected):
                self.assertEqual(0, self.run_runner(fake, selected))
                self.assertEqual(selected, built)
                self.assertEqual([name for name in selected if name.endswith(".Tests")], tested)
        with self.assertRaisesRegex(ValueError, "Unknown module filter projects"):
            self.run_runner(fake, ["Missing.Tests"])

    def test_selection_follows_references_and_linked_resources_after_source_deletion(self):
        # App and A.Tests both consume Core through Lib. B.Tests links C.Tests fixtures.
        for project in self.root.glob("*/*.csproj"):
            project.write_text("<Project/>", encoding="utf-8")
        for name in ["Lib", "Core"]:
            (self.root / name).mkdir()
        (self.root / "Core/Core.csproj").write_text("<Project/>", encoding="utf-8")
        (self.root / "Lib/Lib.csproj").write_text(
            '<Project><ItemGroup><ProjectReference Include="../Core/Core.csproj"/></ItemGroup></Project>')
        for name in ["App", "A.Tests"]:
            (self.root / name / f"{name}.csproj").write_text(
                '<Project><ItemGroup><ProjectReference Include="../Lib/Lib.csproj"/></ItemGroup></Project>',
                encoding="utf-8")
        (self.root / "B.Tests/B.Tests.csproj").write_text(
            '<Project><ItemGroup><EmbeddedResource Include="../C.Tests/fixtures/**/*.csv"/></ItemGroup></Project>',
            encoding="utf-8")

        def select(*paths):
            return runner.affected_module_projects(paths, self.solution_filter, self.root)

        self.assertEqual(["App", "A.Tests"], select("Core/removed.cs"))
        self.assertEqual(["B.Tests", "C.Tests"], select("C.Tests/fixtures/new.csv"))
        self.assertEqual(["C.Tests"], select("C.Tests/Example.cs"))
        self.assertEqual([], select())
        for path in ["Dir/Deleted.csproj", "src/libs/LazyMortal", "Directory.Build.props", "unmapped.py"]:
            self.assertEqual(["App", *self.names], select(path))
        (self.root / "Directory.Build.props").write_text('<Project><Import Project="$(External)"/></Project>')
        self.assertEqual(["App", *self.names], select("C.Tests/Example.cs"))

    def test_repo_filter_includes_every_module_test_project(self):
        solution, projects = runner.load_filter(runner.DEFAULT_FILTER)
        discovered = (solution.parent / "tests").glob("Bakabase.Modules.*.Tests/*.Tests.csproj")
        self.assertEqual(set(discovered), {p for p in projects if p.name.endswith(".Tests.csproj")})


if __name__ == "__main__":
    unittest.main()
