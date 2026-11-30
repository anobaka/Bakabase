"""Select the native packages exercised by the release build validation workflow."""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path


# These files are used only by the local Compose/source-image flow. It gets
# its own contract checks. New Docker inputs also exercise both native RIDs.
COMPOSE_FILES = {
    ".env.example", ".gitignore", "Dockerfile.source", "Dockerfile.source.dockerignore",
    "SourceVersion.targets", "Version.csproj", "build.sh", "image.sh", "package.sh",
    "source.sh", "compose-metadata.py",
    "compose-smoke-test.py", "compose.local.example.yaml", "compose.sh", "compose.source.yaml",
    "compose.yaml",
}
FULL_BUILD_FILES = {
    ".github/release-platforms.json",
    ".github/workflows/build-validation.yml", ".github/workflows/_build.yml",
    ".github/workflows/_deploy.yml", ".github/workflows/deploy.yml",
    ".github/scripts/select_release_validation.py", ".github/scripts/wait_for_artifact.py",
}


def select_scope(paths):
    if paths is None or FULL_BUILD_FILES.intersection(paths):
        return "full"
    for path in paths:
        if path.startswith("docker/"):
            name = path.removeprefix("docker/")
            is_contract_test = "/" not in name and name.startswith("test-") and name.endswith(".py")
            if name not in COMPOSE_FILES and not is_contract_test:
                return "containers"
    return "compose"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="PR base SHA; manual runs exercise the full builder")
    args = parser.parse_args()
    paths = None
    if args.base:
        try:
            diff = subprocess.check_output(
                ["git", "diff", "--name-only", "--no-renames", "-z", f"{args.base}...HEAD", "--"]
            )
            paths = os.fsdecode(diff).split("\0")
        except subprocess.CalledProcessError:
            print("::warning::PR diff unavailable; validating all release platforms", file=sys.stderr)

    platforms = json.loads(Path(".github/release-platforms.json").read_text())
    scope = select_scope(paths)
    if scope == "compose":
        platforms = []
    elif scope == "containers":
        platforms = [item for item in platforms if item["runtimeMode"] == "DOCKER"]
    print(f"scope={scope}")
    print("platforms=" + json.dumps(platforms, separators=(",", ":")))


if __name__ == "__main__":
    main()
