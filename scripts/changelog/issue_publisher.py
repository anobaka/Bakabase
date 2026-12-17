"""Local-only release assembly from Git history and a pinned material snapshot."""

import fcntl
import hashlib
import json
import os
import subprocess

import mirror_highlights as m


def digest(data):
    return hashlib.sha256(data).hexdigest()


def row_digest(row):
    return digest(json.dumps(row, sort_keys=True, ensure_ascii=False).encode())


class Materials:
    """Read JSON and known image blobs only. Never run code from the material ref."""

    def __init__(self, repo, ref):
        self.repo = repo
        self.revision = m.git(repo, "rev-parse", "--verify", "--end-of-options", ref + "^{commit}")
        m.require(m.SHA.fullmatch(self.revision), "Missing material revision")

    def blob(self, name, limit):
        spec = self.revision + ":" + name
        size = int(m.git(self.repo, "cat-file", "-s", spec))
        m.require(0 < size <= limit, "Invalid material size")
        data = subprocess.run(
            ["git", "--no-replace-objects", "-C", str(self.repo), "cat-file", "blob", spec],
            env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": "", "GIT_TERMINAL_PROMPT": "0"},
            capture_output=True, timeout=10, check=True,
        ).stdout
        m.require(len(data) == size, "Truncated material")
        return data

    def images(self, rows):
        names = sorted(set().union(*(m.assets(row) for row in rows.values())))
        m.require(len(names) <= m.MAX_FILES, "Too many images")
        files, size = {}, 0
        for name in names:
            data = self.blob(name, 4 * m.MIB)
            m.check_image(name, data)
            size += len(data)
            m.require(size <= m.MAX_MEDIA, "Combined media too large")
            files[name] = data
        return files


def public_links(tags):
    """Public availability is optional. Do not send local identifiers to any service."""
    try:
        return m.public_stories(json.loads(m.fetch(m.SITE + m.MANIFEST, m.MIB)),
                                json.loads(m.fetch(m.ARCHIVE, 4 * m.MIB)), tags)
    except (OSError, ValueError, RuntimeError, KeyError, TypeError, AttributeError, subprocess.SubprocessError):
        return {}


def assemble(args, source, catalog, index):
    data = {
        "stories": json.loads(source.blob("_automation/stories.json", m.MIB)),
        "editions": json.loads(source.blob("_automation/editions.json", m.MIB)),
        "links": json.loads(source.blob("_automation/links.json", m.MIB)),
        "overrides": json.loads(args.overrides.read_bytes()) if args.overrides else {},
        "catalog": catalog, "index": index,
        "published": {} if args.offline else public_links(args.tags_repo),
    }
    # This executable is installed separately. A materials update cannot change it.
    result = subprocess.run([args.node, str(args.assembler), str(args.build_repo.resolve())],
                            input=json.dumps(data).encode(), capture_output=True, check=True, timeout=105)
    payload = json.loads(result.stdout)
    rows = {}
    for row in payload["rows"]:
        m.validate(row)
        name = row["version"]
        m.require(name in catalog and name not in rows, "Unknown or duplicate version")
        if "revision" in row or "publicVersion" in row:
            proof = data["published"].get(row["revision"])
            m.require(proof and row["publicVersion"] == proof["version"], "Unverified public link")
        rows[name] = row
    return rows, set(payload["coverage"])


def owned_rows(root, state, adopt, catalog, previous):
    if adopt:
        m.require(not state.exists() and digest((root / m.MANIFEST).read_bytes()) == adopt,
                  "Legacy manifest changed or migration already complete")
        saved = {v: {"sha256": row_digest(row), "revision": catalog[v]["revision"]}
                 for v, row in previous.items()}
    else:
        saved = json.loads(state.read_bytes()) if state.exists() else {}
    for version, proof in saved.items():
        m.require(version in previous and proof["sha256"] == row_digest(previous[version]),
                  "Locally edited release requires review")
        if version in catalog:
            m.require(proof["revision"] == catalog[version]["revision"], "Cannot reassign an installed version")
    return saved


def issues(row):
    return {change[0] for change in row["changes"]}


def reconcile(args, catalog, rows, coverage, media):
    """Only replace entries tracked by a private receipt or explicitly adopted."""
    root = args.feed.resolve() / "changelogs/site"
    old = m.existing_rows(root)
    saved = owned_rows(root, args.state, args.adopt_manifest, catalog, old)
    for v, row in rows.items():
        # Temporary public outages must not strip a previously verified link.
        if v not in saved or "publicVersion" not in old[v]:
            continue
        if "publicVersion" in row:
            m.require(all(row[k] == old[v][k] for k in ("revision", "publicVersion")), "Origin changed")
        elif issues(old[v]) == issues(row):
            row.update(publicVersion=old[v]["publicVersion"], revision=old[v]["revision"])
    # A legacy exact-parent match may have put a story on a later merge-only
    # build. Retire it only if its real range was read and every issue moved.
    represented = {(row["channel"], i) for row in rows.values() for i in issues(row)}
    retire = {v for v in saved if args.adopt_manifest and v in coverage and v not in rows
              and issues(old[v]) and all((old[v]["channel"], i) in represented for i in issues(old[v]))}
    receipt = {v: p for v, p in saved.items() if v not in retire}
    receipt.update({v: {"sha256": row_digest(row), "revision": catalog[v]["revision"]}
                    for v, row in rows.items()})
    count, changed = m.mirror(root, rows, media, args.read_back.rstrip("/") + "/changelogs/site/",
                              args.publish, managed=set(saved), retire=retire,
                              receipt=(args.state, json.dumps(receipt, sort_keys=True).encode()))
    return {"mode": "published" if args.publish else "preview", "matched": count, "changed": changed,
            "versions": list(rows), "reassigned": sorted(retire)}


def publish(args, catalog_bytes, index_bytes):
    # The receipt contains private commit IDs. Never write it beside public assets.
    state = args.state.absolute()
    m.require(state.resolve() == state and state.parent.is_dir() and args.feed.resolve().parent not in state.parents,
              "Private state must be outside the served directory")
    m.require(not state.exists() or state.is_file(), "Unsafe receipt")
    source = Materials(args.stories_repo, args.stories_ref)
    catalog = json.loads(catalog_bytes)
    rows, coverage = assemble(args, source, catalog, json.loads(index_bytes))
    media = source.images(rows)
    with args.lock.open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        m.require(catalog_bytes == args.catalog.read_bytes() and
                  index_bytes == (args.feed / "changelogs/index.json").read_bytes(), "Feed changed during scan")
        return reconcile(args, catalog, rows, coverage, media)
