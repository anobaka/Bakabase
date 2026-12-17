# Mirroring illustrated release notes

The updater's original Markdown archive and the website highlights have separate
lifecycles. `build_changelog_archive.py` runs on public release CI. It includes a
`revision` only if GitHub received a full commit ID as the release target.

`mirror_highlights.py` is an optional publisher for self-hosted feeds. It runs on
a Unix **publishing host**, never on Windows clients. It requires Git, Python 3.9+
and a feed that already serves `changelogs/index.json`. It does not change update
settings or write packages, the channel manifest, the archive index or versioned
Markdown.

## Building independent notes for a local feed

Local deployments can contain part of a public release, several releases, or
changes that have not been released publicly yet. Supply a local checkout of
[Bakabase.Docs](https://github.com/anobaka/Bakabase.Docs) and a reviewed copy
of its assembler to select stories from each local Git range. This mode
requires Node 24 and Python 3.9+. It works without access to GitHub or Pages.

Install `_automation/{local,compose,ranges}.cjs` and
`assets/release-schema.js` from the reviewed Docs revision together, preserving
their relative paths. Keep the tool installation and the private receipt
outside the served directory. The publisher reads only committed data and
approved media from the local Docs ref. Updating the ref does not update the
installed code.

```sh
python3 scripts/changelog/mirror_highlights.py \
  --feed "$FEED_ROOT" --catalog "$BUILD_CATALOG" --lock "$PUBLISH_LOCK" \
  --build-repo "$BUILD_CHECKOUT" --tags-repo "$PUBLIC_CHECKOUT" \
  --read-back "$UPDATE_BASE_URL" --stories-repo "$DOCS_CHECKOUT" \
  --stories-ref main --assembler "$TOOLS/_automation/local.cjs" \
  --node "$NODE" --state "$PRIVATE_STATE/issue-stories.json" --offline
```

Review the preview, then add `--publish`. Remove `--offline` to discover
optional website links. A link requires an exact verified public revision
and the same set of illustrated issues. Each local release keeps its own
version and publication date. A missing link does not block publication.
An optional `--overrides` JSON file can supply local `stories`, `editions` and
commit-to-issue `links` in the [shared formats](https://github.com/anobaka/Bakabase.Docs/tree/main/_automation).
Use only text approved for the audience of the feed.

For a one-time migration, back up the old mirror and confirm every row in
`changelogs/site/assets/releases.json` belongs to the old generator. Pass
`--adopt-manifest` with the reviewed file's SHA-256 to both preview and publish.
The `reassigned` list identifies obsolete merge-only entries whose issues
are all represented in other verified ranges. Missing ranges retain their
prior rows. Subsequent updates require the private receipt. Manual changes
or reassigned build IDs stop publication for review.

## Legacy exact-revision mirror

### Inputs

- A private build catalog keyed by local version. Each record contains the same
  `version`, the full Git `revision` of the packaged build and the Velopack
  `channel` (`win` or `beta`).
- The actual Git checkout containing those build objects. Direct builds use their
  own revision. For two-parent integration commits, **the second parent must
  identify the public source**. A different merge convention needs an explicit
  mapping before using this helper.
- Public website content at `https://www.bakabase.com/assets/releases.json` and
  the public CDN changelog index. A local checkout with trusted public tags can
  supply missing revision evidence for older archive entries.
- The file lock shared with the package publisher. Only one process can publish
  at a time. The tool reads the catalog and index again under that lock.

Run a preview first, supplying your own local paths and the base URL actually used
by your clients.

```sh
python3 scripts/changelog/mirror_highlights.py \
  --feed "$FEED_ROOT" --catalog "$BUILD_CATALOG" --lock "$PUBLISH_LOCK" \
  --build-repo "$BUILD_CHECKOUT" --tags-repo "$PUBLIC_CHECKOUT" \
  --read-back "$UPDATE_BASE_URL"
```

Add `--publish` to write and read back the verified files. Run this after
a successful desktop publication and periodically to pick up later website edits.
Set an outer timeout in your scheduler. A network or validation failure should
retry separately from package publication.

### Selection and recovery

A story needs a corresponding published CDN entry and an exact, unambiguous
commit on the same major/minor line and release channel. Available revision
evidence must agree. No version arithmetic is used. Local versions without a
match continue to use their existing notes. A matched entry retains its public
`revision` and `publicVersion`, but uses the local version and publication date.
Only the supported text fields, demo and gallery are copied. The build catalog
and private commit IDs are not published.

Images are limited to known demo assets and up to eight gallery filenames per
entry under `imgs/v25/`. Each image is bounded to 4 MiB. The batch is limited
to 96 paths and 48 MiB, and the final JSON to 1 MiB. Serve the mirrored assets
without redirects, below `changelogs/site/` in the update root. Keep the same
relative paths as on the website.

The publisher validates the source documents and media before writing. It
checks every image via the feed URL before atomically replacing the highlights
manifest. Failed read-back restores the previous files. Missing upstream entries
are retained. A conflicting origin for an existing version requires manual
review. Removing the optional `site` directory from service restores Markdown-only
behavior after client caches expire. Preserve any independently maintained files.

Run the offline tests from the repository root.

```sh
python3 -m unittest discover -s scripts/changelog -p 'test_*.py'
```
