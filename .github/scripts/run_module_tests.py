#!/usr/bin/env python3
"""Build the selected roots of the module CI filter together, then test in parallel."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_FILTER = ROOT / "src/Bakabase.ModuleTests.slnf"


def load_filter(solution_filter):
    solution = json.loads(solution_filter.read_text(encoding="utf-8"))["solution"]
    solution_path = (solution_filter.parent / solution["path"].replace("\\", "/")).resolve()
    if not solution_path.is_file():
        raise ValueError(f"Solution does not exist: {solution_path}")
    projects = [
        (solution_path.parent / project.replace("\\", "/")).resolve()
        for project in solution["projects"]
    ]
    for project in projects:
        if not project.is_file():
            raise ValueError(f"Project does not exist: {project}")
    tests = [project for project in projects if project.name.endswith(".Tests.csproj")]
    if not tests:
        raise ValueError("The solution filter contains no *.Tests.csproj projects")
    if len({project.stem for project in projects}) != len(projects):
        raise ValueError("Project names must be unique in the module filter")
    return solution_path, projects


def project_inputs(project):
    """Read the repo's literal ProjectReferences and linked source/resource paths."""
    if not project.is_file():
        return None
    references = set()
    inputs = {project.parent}
    for item in ET.parse(project).iter():
        tag = item.tag.rsplit("}", 1)[-1]
        if tag == "Import":
            # Runtime adapters share this checked-in, literal props file. Walk
            # it as a graph node. Unknown MSBuild expressions still run all tests.
            if item.get("Project") != "../Integration.props":
                return None
            references.add((project.parent / item.get("Project")).resolve())
            continue
        for include in item.get("Include", "").replace("\\", "/").split(";"):
            include = include.replace("$(MSBuildThisFileDirectory)", project.parent.as_posix() + "/")
            if any(token in include for token in ("$(", "@(", "%(")):
                return None
            if tag == "ProjectReference":
                if include.endswith("plugins/runtime/*/Bakabase.Integrations.*.csproj"):
                    adapters = list(project.parent.glob(include))
                    if not adapters:
                        return None
                    references.update(p.resolve() for p in adapters)
                    continue
                if not include or any(char in include for char in "*?"):
                    return None
                references.add((project.parent / include).resolve())
            elif ".." in Path(include).parts or Path(include).is_absolute():
                # Watch the whole fixed prefix of linked globs. This also covers
                # removed files and MSBuild's zero-directory match for **/.
                prefix = (project.parent / include).resolve()
                while "*" in str(prefix) or "?" in str(prefix):
                    prefix = prefix.parent
                inputs.add(prefix)
    return references, inputs


def shared_build_adds_inputs(directory):
    # Implicit imports with project references/linked inputs would change the
    # graph for descendants, including on later PRs editing ordinary sources.
    for name in ("Directory.Build.props", "Directory.Build.targets", "Directory.Packages.props"):
        file = directory / name
        if file.is_file() and project_inputs(file) != (set(), {directory}):
            return True
    return False


def affected_module_projects(paths, solution_filter=DEFAULT_FILTER, root=ROOT):
    """Map backend inputs to consuming filter roots. None requests the full suite."""
    _, roots = load_filter(solution_filter)
    all_names = [project.stem for project in roots]
    if paths is None:
        return all_names
    changed = {root / path for path in paths}
    if not changed:
        return []
    # A graph edit can remove the only edge to a consumer. Submodule revisions
    # and shared build files can also affect projects outside their directory.
    libraries = root / "src/libs"
    if any(path.suffix.lower() in {".csproj", ".props", ".targets", ".sln", ".slnf"}
           or path.is_relative_to(libraries) for path in changed):
        return all_names

    consumers = defaultdict(set)
    owners = defaultdict(set)
    pending = roots.copy()
    visited = set()
    checked_directories = set()
    while pending:
        project = pending.pop()
        if project in visited or project.is_relative_to(libraries):
            continue
        visited.add(project)
        for directory in project.parents:
            if directory in checked_directories or not directory.is_relative_to(root):
                break
            checked_directories.add(directory)
            if shared_build_adds_inputs(directory):
                return all_names
        # Include conditional references conservatively. Defer an unsupported
        # MSBuild expression or a missing reference to the regular full build.
        details = project_inputs(project)
        if details is None:
            return all_names
        references, inputs = details
        for path in changed:
            if any(path.is_relative_to(prefix) for prefix in inputs):
                owners[path].add(project)
        for dependency in references:
            consumers[dependency].add(project)
            pending.append(dependency)

    if changed - owners.keys():
        return all_names
    affected = set().union(*owners.values())
    pending = list(affected)
    while pending:
        upstream = consumers[pending.pop()] - affected
        affected.update(upstream)
        pending.extend(upstream)
    return [project.stem for project in roots if project in affected]


def prepare(solution_filter, solution, projects, configuration):
    # All selected projects share one restore/build graph before test processes
    # start. Keep partial filters outside the checkout, including on failure.
    with tempfile.TemporaryDirectory() as temporary:
        if projects is not None:
            solution_filter = Path(temporary) / "Modules.slnf"
            solution_filter.write_text(json.dumps({"solution": {
                "path": str(solution),
                "projects": [str(project.relative_to(solution.parent)) for project in projects],
            }}), encoding="utf-8")
        command = ["dotnet", "build", str(solution_filter), "--configuration", configuration]
        return subprocess.run(command, cwd=ROOT, check=False).returncode


@dataclass(frozen=True)
class TestResult:
    project: Path
    returncode: int
    elapsed: float
    log: Path
    error: str = ""


def run_project(project, results_directory, configuration):
    directory = results_directory / project.stem
    log = directory / "test.log"
    started = time.monotonic()
    try:
        directory.mkdir(parents=True, exist_ok=True)
        command = [
            "dotnet", "test", str(project), "--configuration", configuration,
            "--no-build", "--no-restore", "--", "--minimum-expected-tests", "1", "--report-trx",
            "--results-directory", str(directory),
        ]
        with log.open("w", encoding="utf-8") as output:
            completed = subprocess.run(command, cwd=ROOT, stdout=output,
                                       stderr=subprocess.STDOUT, check=False)
        return TestResult(project, completed.returncode, time.monotonic() - started, log)
    except OSError as error:
        return TestResult(project, 1, time.monotonic() - started, log, str(error))


def run(solution_filter, results_directory, workers=4, configuration="Debug", project_names=None):
    if workers < 1:
        raise ValueError("workers must be positive")
    solution_filter = solution_filter.resolve()
    results_directory = results_directory.resolve()
    solution, all_projects = load_filter(solution_filter)
    projects = all_projects
    if project_names is not None:
        if not isinstance(project_names, list) or not all(isinstance(name, str) for name in project_names):
            raise ValueError("Expected a JSON list of project names")
        unknown = set(project_names) - {project.stem for project in all_projects}
        if unknown:
            raise ValueError(f"Unknown module filter projects: {sorted(unknown)}")
        projects = [project for project in all_projects if project.stem in project_names]
    if not projects:
        print("No module projects selected")
        return 0
    print("Building " + ", ".join(project.stem for project in projects), flush=True)
    if prepare(solution_filter, solution, None if projects == all_projects else projects, configuration):
        print("::error::Module restore/build failed; tests were not started", file=sys.stderr)
        return 1

    projects = [project for project in projects if project.name.endswith(".Tests.csproj")]
    results = []
    print(f"Running {len(projects)} module test projects with {workers} workers", flush=True)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        pending = {
            pool.submit(run_project, project, results_directory, configuration): project
            for project in projects
        }
        for future in as_completed(pending):
            project = pending[future]
            try:
                result = future.result()
            except Exception as error:
                # Still await and report every other project if launching one failed.
                result = TestResult(project, 1, 0, results_directory / project.stem / "test.log", str(error))
            results.append(result)
            status = "PASS" if result.returncode == 0 else "FAIL"
            print(f"{status} {project.stem}: {result.elapsed:.1f} s, exit {result.returncode}; log: {result.log}", flush=True)
            if result.returncode:
                print(f"::group::{project.stem} failure output", flush=True)
                if result.error:
                    print(result.error, flush=True)
                if result.log.is_file():
                    print(result.log.read_text(encoding="utf-8", errors="replace"), flush=True)
                print("::endgroup::", flush=True)

    failures = sorted(result.project.stem for result in results if result.returncode)
    print(f"Module results: {len(results) - len(failures)} passed, {len(failures)} failed", flush=True)
    for project in failures:
        print(f"::error::Test project failed: {project}", file=sys.stderr)
    return 1 if failures else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--solution-filter", type=Path, default=DEFAULT_FILTER)
    parser.add_argument("--results-directory", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--configuration", default="Debug")
    parser.add_argument("--projects-json", type=json.loads, help="JSON list of selected project names")
    args = parser.parse_args()
    return run(args.solution_filter, args.results_directory, args.workers, args.configuration, args.projects_json)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError) as error:
        print(f"::error::Unable to run module tests: {error}", file=sys.stderr)
        sys.exit(1)
