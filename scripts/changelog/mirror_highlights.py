#!/usr/bin/env python3
"""Mirror illustrated release notes into a self-hosted Bakabase feed. See README.md."""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


SITE = "https://www.bakabase.com/"
ARCHIVE = "https://cdn-public.anobaka.com/app/bakabase/releases/changelogs/index.json"
MANIFEST = "assets/releases.json"
MIB = 1024 * 1024
MAX_MEDIA = 48 * MIB
MAX_FILES = 96
SHA = re.compile(r"[0-9a-f]{40}")
VERSION = re.compile(r"(\d+\.\d+)\.\d+(-beta(?:\.\d+)?)?")
FILENAME = re.compile(r"[a-z0-9][a-z0-9_-]{0,95}\.(?:jpg|png|webp)")
DEMOS = {
    "collection": ("assets/library.png", "assets/by-file.png", "assets/by-folder.png",
                   "imgs/v25/resource-detail-hero-cn.png"),
    "copy": (),
    "marks": ("assets/mark-preview.png", "assets/file-groups.png"),
    "devices": ("imgs/v24/multi-device-map-cn.jpg", "imgs/v24/multi-device-map-en.jpg",
                "imgs/v24/download-center.webp", "imgs/v24/resource-folder-naming.png"),
    "changelog": ("assets/changelog.png",),
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def pair(v):
    return (isinstance(v, list) and len(v) == 2 and
            all(isinstance(s, str) and s.strip() and len(s) <= 4096 for s in v))


def assets(row):
    """Only locally known demo files and reviewed gallery names can become paths."""
    demo = row.get("demo")
    require(demo is None or demo in DEMOS, "Unsupported demo")
    gallery = row.get("gallery", [])
    require(isinstance(gallery, list) and len(gallery) <= 8 and (gallery or "gallery" not in row),
            "Unexpected gallery")
    paths = set(DEMOS.get(demo, ()))
    for item in gallery:
        require(isinstance(item, list) and len(item) == 3 and pair(item[1:]) and
                isinstance(item[0], str) and FILENAME.fullmatch(item[0]), "Invalid illustration")
        paths.add("imgs/v25/" + item[0])
    return paths


def validate(row):
    require(isinstance(row, dict), "Invalid release")
    version = row.get("version")
    match = VERSION.fullmatch(version) if isinstance(version, str) else None
    require(match and row.get("channel") == ("beta" if match[2] else "stable"), "Invalid version or channel")
    require(date.fromisoformat(row["date"]).isoformat() == row["date"], "Invalid date")
    require(all(pair(row.get(k)) for k in ("title", "short", "intro")), "Invalid release text")
    changes = row.get("changes")
    require(isinstance(changes, list) and changes, "Missing changes")
    for change in changes:
        require(isinstance(change, list) and len(change) == 5 and type(change[0]) is int and
                0 < change[0] <= 2147483647 and pair(change[1:3]) and pair(change[3:]), "Invalid change")
    assets(row)
    return match[1], row["channel"]


def git(repo, *args):
    # Only local objects. Never submit build IDs to an external service.
    result = subprocess.run(
        ["git", "--no-replace-objects", "-C", str(repo), *args], timeout=10, capture_output=True,
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_TERMINAL_PROMPT": "0", "LC_ALL": "C"})
    return result.stdout.decode("ascii").strip() if result.returncode == 0 else ""


def public_stories(rows, index, tags):
    """Index published stories by an unambiguous commit, never by a version offset."""
    public = {r["version"]: r for r in index["releases"]}
    require(len(public) == len(index["releases"]), "Ambiguous published release")
    result, seen = {}, set()
    for row in rows:
        validate(row)
        version = row["version"]
        require(version not in seen, "Duplicate public version")
        seen.add(version)
        release = public.get(version)
        if (not release or release.get("tag") != "v" + version or
                release.get("prerelease") is not (row["channel"] == "beta")):
            continue
        tag = git(tags, "rev-parse", "--verify", "refs/tags/v" + version + "^{commit}") if tags else ""
        sha = release.get("revision", tag)
        if (not SHA.fullmatch(sha) or (tag and tag != sha) or row.get("revision", sha) != sha):
            continue
        # Two versions for the same revision are ambiguous, including on a retry.
        result[sha] = None if sha in result else row
    return result


def select(catalog, local_index, public, repo):
    """Only the binary's own revision or the upstream parent of a two-parent integration."""
    result = {}
    for row in local_index["releases"]:
        version = row["version"]
        match = VERSION.fullmatch(version)
        build = catalog.get(version)
        if not match or not build:
            continue
        channel = "beta" if match[2] else "stable"
        revision = build["revision"]
        require(build["version"] == version and SHA.fullmatch(revision) and
                build["channel"] == ("beta" if match[2] else "win") and
                row.get("prerelease") is bool(match[2]), "Local index and build catalog disagree")
        parents = git(repo, "show", "-s", "--format=%H %P", revision, "--").split()
        if not parents or parents[0] != revision:
            continue
        sha = revision if revision in public or len(parents) != 3 else parents[2]
        story = public.get(sha)
        if not story or validate(story) != (match[1], channel):
            continue
        # Only publish the public commit. Keep build receipts, local hashes and URLs private.
        mapped = {k: story[k] for k in ("channel", "title", "short", "intro", "changes", "demo", "gallery") if k in story}
        mapped.update(version=version, date=row["publishedAt"][:10], publicVersion=story["version"], revision=sha)
        validate(mapped)
        require(version not in result, "Duplicate local version")
        result[version] = mapped
    return result


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url, limit):
    """Bound memory and time. Reject redirects and avoid a proxy for local read-back."""
    opener = build_opener(ProxyHandler({}), NoRedirect())
    with opener.open(Request(url, headers={"Cache-Control": "no-cache"}), timeout=10) as response:
        data = response.read(limit + 1)
        require(response.status == 200 and 0 < len(data) <= limit, "Invalid file size or response")
        return data


def check_image(name, data):
    valid = (name.endswith(".png") and data.startswith(b"\x89PNG\r\n\x1a\n") or
             name.endswith(".jpg") and data.startswith(b"\xff\xd8\xff") or
             name.endswith(".webp") and data.startswith(b"RIFF") and data[8:12] == b"WEBP")
    require(valid and len(data) <= 4 * MIB, "Invalid image type or size")


def path_for(root, name):
    path = root / name
    require(path.resolve() == path and root in path.parents, "Unsafe mirror path")
    require(not path.exists() or path.is_file(), "Expected a regular file")
    return path


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temporary = Path(temp.name)
        try:
            temp.write(data)
            temp.flush()
            os.fsync(temp.fileno())
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)


def download_images(rows):
    names = sorted(set().union(*(assets(row) for row in rows.values())))
    require(len(names) <= MAX_FILES, "Too many images")
    files = {}
    size = 0
    for name in names:
        data = fetch(SITE + name, 4 * MIB)
        check_image(name, data)
        size += len(data)
        require(size <= MAX_MEDIA, "Combined media too large")
        files[name] = data
    return files


def existing_rows(root):
    manifest = path_for(root, MANIFEST)
    previous = {}
    if manifest.exists():
        require(manifest.stat().st_size <= MIB, "Existing manifest too large")
        for old in json.loads(manifest.read_bytes()):
            name = old["version"]
            require(name not in previous, "Duplicate version in existing mirror")
            previous[name] = old
    return previous


def mirror(root, rows, media, read_back, publish=False, *, managed=None, retire=(), receipt=None):
    """Caller holds the feed publication lock. Markdown and Velopack stay untouched."""
    previous = existing_rows(root)
    require(not retire or (managed and set(retire) <= managed), "Unverified migration")
    for name, item in rows.items():
        if name in previous:
            if managed is not None:
                require(name in managed, "Cannot replace unmanaged local content")
                continue
            old = previous[name]
            require((old.get("publicVersion"), old.get("revision")) ==
                    (item["publicVersion"], item["revision"]), "Existing version has a different origin")
    if not rows:
        return 0, 0
    # Website lag or temporarily missing releases must not drop verified entries.
    all_rows = [*rows.values(), *(r for v, r in previous.items() if v not in rows and v not in retire)]
    doc = (json.dumps(all_rows, ensure_ascii=False, indent=2) + "\n").encode()
    require(len(doc) <= MIB, "Combined manifest too large")
    # Keep the manifest last. All images must be available before a reader can discover a new version.
    files = {**media, MANIFEST: doc}
    changed = {}
    for name, data in files.items():
        path = path_for(root, name)
        limit = MIB if name == MANIFEST else 4 * MIB
        require(not path.exists() or path.stat().st_size <= limit, "Existing file too large")
        old = path.read_bytes() if path.exists() else None
        if old != data:
            if name != MANIFEST and old is not None:
                # A private installation might already use this name in a locally authored story.
                replaced = set(rows).union(retire)
                require(any(name in assets(r) for r in previous.values() if r["version"] in replaced)
                        and not any(name in assets(r) for r in previous.values() if r["version"] not in replaced),
                        "A local illustration would be overwritten")
            changed[name] = old
    if publish:
        written = []
        try:
            for name, data in files.items():
                if name in changed:
                    atomic(path_for(root, name), data)
                    written.append(name)
                require(fetch(read_back + name, len(data)) == data, "Mirror verification failed")
            if receipt is not None:
                atomic(*receipt)
        except Exception:
            for name in reversed(written):
                path = path_for(root, name)
                if changed[name] is None:
                    path.unlink()
                else:
                    atomic(path, changed[name])
            raise
    return len(rows), len(changed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--feed", type=Path, required=True, help="Served releases directory")
    parser.add_argument("--catalog", type=Path, required=True, help="Private local build catalog")
    parser.add_argument("--build-repo", type=Path, required=True)
    parser.add_argument("--tags-repo", type=Path, help="Trusted local public release tags for older index entries")
    parser.add_argument("--lock", type=Path, required=True, help="Existing publisher lock file")
    parser.add_argument("--read-back", required=True, help="Updater base URL ending in /releases/")
    parser.add_argument("--publish", action="store_true", help="Write and verify files. Default is a dry run.")
    group = parser.add_argument_group("Independent release notes from a local checkout of Bakabase.Docs")
    group.add_argument("--stories-repo", type=Path)
    group.add_argument("--stories-ref", default="main")
    group.add_argument("--assembler", type=Path, help="Audited _automation/local.cjs")
    group.add_argument("--node", default="node")
    group.add_argument("--state", type=Path, help="Private ownership receipt outside the served directory")
    group.add_argument("--overrides", type=Path, help="Optional local additions and editorial copy")
    group.add_argument("--adopt-manifest", help="One-time reviewed SHA-256 of a legacy generated manifest")
    group.add_argument("--offline", action="store_true", help="Skip optional public link discovery")
    args = parser.parse_args()
    url = urlsplit(args.read_back)
    require(url.scheme in ("https", "http") and url.hostname and not url.username and not url.password
            and not url.fragment and not url.query, "Invalid feed URL")
    require(args.feed.is_dir() and not args.feed.is_symlink(), "Missing local feed")
    index = args.feed / "changelogs/index.json"
    catalog = args.catalog.read_bytes()
    versions = index.read_bytes()
    if args.stories_repo:
        from issue_publisher import publish
        require(args.state and args.assembler, "Independent publishing requires a receipt and assembler")
        print(json.dumps(publish(args, catalog, versions)))
        return
    require(not (args.state or args.assembler or args.adopt_manifest or args.offline or args.overrides),
            "Incomplete independent publishing options")
    public = public_stories(json.loads(fetch(SITE + MANIFEST, MIB)), json.loads(fetch(ARCHIVE, 4 * MIB)), args.tags_repo)
    rows = select(json.loads(catalog), json.loads(versions), public, args.build_repo)
    media = download_images(rows)
    import fcntl
    with args.lock.open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require(catalog == args.catalog.read_bytes() and versions == index.read_bytes(), "Publisher changed during scan")
        count, changed = mirror(args.feed.resolve() / "changelogs/site", rows, media,
                                args.read_back.rstrip("/") + "/changelogs/site/", args.publish)
    print(json.dumps({"mode": "published" if args.publish else "preview", "matched": count, "changed": changed}))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Neither remote response bodies nor private deployment paths belong in public logs.
        print(f"Could not mirror release notes ({type(exc).__name__})", file=sys.stderr)
        sys.exit(1)
