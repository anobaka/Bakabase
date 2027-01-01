"""Select the PR suites and the builds that supply their artifacts."""

import argparse
import json
import os
from pathlib import Path
import subprocess

from run_module_tests import affected_module_projects


MAIN = "backend-main-shards"
MAIN_BUILD = "backend-main-build"
MODULES = "backend-module-tests"
QUALITY = "frontend-quality"
WEB = "frontend-build"
HOST = "federation-build"
PROTOCOL = "federation-protocol"
BROWSER = "federation-browser"
PUBLISH = "federation-publish"
USERSCRIPT = "userscript"
DOCS = "documentation"

# Artifact-producing jobs are added below once all paths have been classified.
SERVER = {MAIN, MODULES, PROTOCOL, BROWSER, PUBLISH}
FULL = SERVER | {QUALITY, USERSCRIPT, DOCS}
ACQUISITION_TEMPLATES = "src/web/src/pages/acquisition/components/ImportSharedListModal/templates/"


def reads_backend_in_vitest(path):
    # Workflow metadata/trigger translations and the embedded setup pages have
    # Vitest contracts which read C# or HTML straight from the source tree.
    return path.startswith((
        "src/apps/Bakabase.Service/Components/ServerData/",
        "src/apps/Bakabase.Service/Components/Acquisition/Steps/",
    )) or (path.endswith(".cs") and any(word in path for word in (
        "Workflow", "Trigger", "BuiltinAcquisitionRecipes",
    )))


def suites_for(path):
    if path.startswith("docs/") or path in {
        "README.md", "README-en.md", ".github/scripts/check_docs.py", ".github/scripts/test_check_docs.py",
    }:
        return {DOCS}
    if path.startswith(".claude/") or path in {
        "AGENTS.md", "LICENSE", ".github/UPGRADE_NOTICE.md",
    }:
        return set()
    if path.startswith(("src/apps/mobile/", "scripts/mobile/", "docker/")):
        # The mobile and release-validation workflows own these paths.
        return set()
    if path.startswith("src/scripts/baka-monkey/"):
        return {USERSCRIPT}
    if path.startswith("plugins/"):
        jobs = {MODULES, PUBLISH}
        if path.endswith("/userscript.js"):
            jobs.add(USERSCRIPT)
        if path.startswith("plugins/runtime/"):
            # TestKit loads the same adapters for the legacy integration suites.
            jobs.add(MAIN)
        return jobs
    if path.startswith("src/web/"):
        if path.endswith((".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx")) or path in {
            "src/web/vitest.config.ts", "src/web/eslint.config.mjs",
        }:
            return {QUALITY}
        jobs = {QUALITY, BROWSER}
        if path.startswith(ACQUISITION_TEMPLATES):
            jobs.add(MODULES)
        return jobs
    if path.startswith("src/tests/"):
        if path.startswith("src/tests/Bakabase.Modules.") and ".Tests/" in path:
            jobs = {MODULES}
            # Bakabase.Tests.csproj links sources and fixtures from these projects.
            if path.startswith((
                "src/tests/Bakabase.Modules.ThirdParty.Tests/Fixtures/Bilibili/",
                "src/tests/Bakabase.Modules.ThirdParty.Tests/Bilibili/Shared/",
                "src/tests/Bakabase.Modules.DataSync.Tests/TestKinds/",
            )):
                jobs.add(MAIN)
            return jobs
        if path.startswith(("src/tests/Bakabase.Tests/", "src/tests/Bakabase.Tests.InstanceProbe/")):
            return {MAIN}
        if path.startswith("src/tests/Bakabase.TestKit/"):
            return {MAIN, MODULES}
        if path.startswith("src/tests/federation-smoke/"):
            return {PROTOCOL}
        if path.startswith("src/tests/federation-browser-smoke/"):
            return {BROWSER}
        if path.startswith("src/tests/Bakabase.Federation.TestHost/"):
            return {PROTOCOL, BROWSER}
        if path.startswith("src/tests/upgrade-tests/"):
            return {PUBLISH}
    if path in {
        ".github/scripts/run_module_tests.py", ".github/scripts/test_run_module_tests.py",
        "src/Bakabase.ModuleTests.slnf",
    }:
        return {MODULES}
    if path == ".github/scripts/run_main_tests.py":
        return {MAIN}
    if path == ".github/scripts/trx_timing_summary.py":
        return {MAIN, MODULES}
    if path in {
        ".github/workflows/_build.yml", ".github/workflows/_deploy.yml",
        ".github/workflows/_release.yml", ".github/workflows/_package_acceptance.yml",
        ".github/scripts/mirror_updates.py", ".github/scripts/oss_run.py",
        "src/scripts/check-release-contract.py", "src/scripts/prepare-macos-plist.py",
    }:
        return {PUBLISH}
    if path in {
        ".github/workflows/build-validation.yml", ".github/workflows/deploy.yml",
        ".github/release-platforms.json", ".github/workflows/mobile-ci.yml",
        ".github/workflows/mobile-dev-build.yml", ".github/workflows/mobile-release.yml",
        ".github/workflows/_mobile_build.yml", ".github/workflows/_mobile_distribute.yml",
        ".github/workflows/_cdn_refresh.yml", ".github/scripts/refresh_cdn.py",
        ".github/scripts/wait_for_artifact.py", ".github/scripts/select_release_validation.py",
    } or path.startswith(".github/scripts/test_"):
        # Workflow-helper tests run in the planner, even on a docs-only PR.
        return set()
    if path.startswith(("src/apps/Bakabase.Shell/", "src/apps/Bakabase.App/")):
        # The Linux test host links Service and Remoting. Desktop project graphs,
        # identities and plists are also checked by the publish contract.
        jobs = {MAIN, MODULES}
        if path.endswith((".csproj", ".props", ".targets", "/Info.plist", "/Program.cs")):
            jobs.add(PUBLISH)
        return jobs
    if path.startswith(("src/apps/", "src/modules/", "src/plugins/", "src/abstractions/", "src/legacy/",
                        "src/libs/", "src/tools/")):
        return SERVER
    # Shared build inputs, workflow/planner edits and new top-level areas exercise
    # every PR suite until their dependencies are known.
    return FULL


def plan(paths=None, suite="full"):
    if suite == "platforms":
        return {"jobs": [WEB], "module_projects": [], "web_lanes": []}
    if suite == "packages":
        return {"jobs": [], "module_projects": [], "web_lanes": []}

    jobs = set()
    module_paths = []
    backend_web_contracts = False
    run_full = paths is None
    for path in paths or ():
        selected = suites_for(path)
        if selected == FULL:
            run_full = True
            break
        jobs.update(selected)
        if MODULES in selected:
            module_paths.append(path)
            if path.startswith("plugins/"):
                # The packaging test runs pack-bkp.py as a child process, so
                # its external input cannot be inferred from ProjectReference.
                module_paths.append("src/tests/Bakabase.Modules.PluginHost.Tests/PluginHostTests.cs")
        backend_web_contracts |= reads_backend_in_vitest(path) and path.startswith((
            "src/apps/", "src/modules/", "src/plugins/", "src/legacy/", "src/tests/Bakabase.Tests/",
        ))

    if run_full:
        jobs = set(FULL)
    web_lanes = []
    if QUALITY in jobs:
        web_lanes = ["static", "1/4", "2/4", "3/4", "4/4"]
    elif backend_web_contracts:
        jobs.add(QUALITY)
        web_lanes = ["backend-contracts"]

    module_projects = []
    if MODULES in jobs:
        module_projects = affected_module_projects(None if run_full else module_paths)
        if not module_projects:
            jobs.remove(MODULES)

    if MAIN in jobs:
        jobs.add(MAIN_BUILD)
    if jobs & {PROTOCOL, BROWSER}:
        jobs.add(HOST)
    if jobs & {BROWSER, PUBLISH}:
        jobs.add(WEB)
    return {"jobs": sorted(jobs), "module_projects": module_projects, "web_lanes": web_lanes}


def changed_paths():
    # PR CI tests the synthetic merge commit. Its first parent is the base we
    # would merge into. Disabling rename detection returns both affected paths.
    diff = subprocess.run(["git", "diff", "--no-renames", "--name-only", "-z", "HEAD^1", "HEAD", "--"],
                          stdout=subprocess.PIPE, check=True)
    return [os.fsdecode(path) for path in diff.stdout.split(b"\0") if path]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", choices=("pull_request", "full", "platforms", "packages"), required=True)
    suite = parser.parse_args().suite
    paths = None
    if suite == "pull_request":
        try:
            paths = changed_paths()
        except subprocess.CalledProcessError:
            print("::warning::PR diff unavailable; scheduling the full Linux suite")
    result = plan(paths, suite)
    print(json.dumps(result, indent=2))
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as output:
        for key, value in result.items():
            print(f"{key}={json.dumps(value)}", file=output)
