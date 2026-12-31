"""Publish RID-qualified copies without changing Velopack's feed or package identity."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

from refresh_cdn import PLATFORMS


UPLOAD_TIMEOUT_SECONDS = 180
UPLOAD_ATTEMPTS = 3
UPLOAD_BACKOFF_SECONDS = 3.0


def collect(root, version, output):
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-(?:beta|rc)(?:\.[0-9]+)?)?", version):
        raise ValueError(f"Unsupported version for update mirror: {version}")
    packages = {}
    for rid in PLATFORMS:
        folder = root / f"vpk-{rid}"
        channel = "beta" if "-" in version else rid.split("-")[0]
        suffix = "" if channel == "win" else "-" + channel
        feed = folder / f"releases.{channel}.json"
        entries = json.loads(feed.read_text(encoding="utf-8-sig"))["Assets"]
        kinds = set()
        for entry in entries:
            kind = entry["Type"]
            if kind not in ("Full", "Delta") or kind in kinds:
                raise ValueError(f"Unexpected {rid} update type: {kind}")
            kinds.add(kind)
            name = f"Bakabase-{version}{suffix}-{kind.lower()}.nupkg"
            if (entry["PackageId"], entry["Version"], entry["FileName"]) != ("Bakabase", version, name):
                raise ValueError(f"Unexpected {rid} feed entry for {name}")
            package = folder / name
            hasher = hashlib.sha256()
            with package.open("rb") as stream:
                for block in iter(lambda: stream.read(1024 * 1024), b""):
                    hasher.update(block)
            digest = hasher.hexdigest()
            size = package.stat().st_size
            if not size or size != entry["Size"] or digest != entry["SHA256"].lower():
                raise ValueError(f"Package does not match manifest: {package}")
            # GitHub has a single flat asset namespace, including for all three beta builds.
            copy = output / f"{rid}-{name}"
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(package, copy)
            packages[copy] = (size, "sha256:" + digest)
        if "Full" not in kinds:
            raise ValueError(f"Missing {rid} full update")
    return packages


def release_assets(repo, tag):
    release = json.loads(subprocess.check_output(["gh", "api", f"repos/{repo}/releases/tags/{tag}"]))
    if release["draft"] or release["tag_name"] != tag:
        raise ValueError(f"Release {tag} is not public")
    return {a["name"]: a for a in release["assets"]}


def check_assets(packages, assets, *, allow_missing=False):
    for file, expected in packages.items():
        asset = assets.get(file.name)
        if allow_missing and (asset is None or asset["state"] != "uploaded"):
            continue
        if (not asset or asset["state"] != "uploaded"
                or (asset["size"], asset.get("digest")) != expected):
            raise ValueError(f"Missing or conflicting GitHub package: {file.name}")


def publish(packages, repo, tag, *, timeout=UPLOAD_TIMEOUT_SECONDS, attempts=UPLOAD_ATTEMPTS,
            backoff=UPLOAD_BACKOFF_SECONDS, sleep_fn=time.sleep):
    # A rerun must never delete a live package while an old feed still references its digest.
    for attempt in range(1, attempts + 1):
        existing = release_assets(repo, tag)
        check_assets(packages, existing, allow_missing=True)
        missing = [
            str(p) for p in packages
            if p.name not in existing or existing[p.name]["state"] != "uploaded"
        ]
        if not missing:
            break
        needs_clobber = any(Path(p).name in existing for p in missing)
        command = ["gh", "release", "upload", tag, "--repo", repo]
        if needs_clobber:
            command.append("--clobber")
        command.extend(missing)
        try:
            subprocess.run(command, check=True, timeout=timeout)
            break
        except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as error:
            if attempt >= attempts:
                raise
            print(
                f"::warning::gh release upload failed/timed out on attempt {attempt}/{attempts} "
                f"({error}); retrying remaining assets...",
                file=sys.stderr,
                flush=True,
            )
            sleep_fn(backoff * attempt)
    check_assets(packages, release_assets(repo, tag))
    for file in packages:
        # Check the exact anonymous download URL used in CDN redirects, without a GitHub token.
        url = f"https://github.com/{repo}/releases/download/{tag}/{file.name}"
        subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location",
                        "--proto-redir", "=https", "--retry", "4", "--retry-all-errors",
                        "--max-time", "45", "--range", "0-0", "--max-filesize", "1",
                        "--output", os.devnull, url], check=True)
        print(f"Verified {file.name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True)
    parser.add_argument("--tag", required=True)
    args = parser.parse_args()
    if args.tag != "v" + args.version:
        parser.error("The update CDN requires a v-prefixed release tag")
    files = collect(Path("vpk-artifacts"), args.version, Path("update-mirror"))
    publish(files, os.environ["GITHUB_REPOSITORY"], args.tag)
