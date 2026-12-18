"""Validate tracked docs offline, including links into files that were renamed or removed."""

from html import unescape
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import posixpath
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

READMES = {"README.md": "/", "README-en.md": "/en/"}
SITES = ("www.bakabase.com", "mirror.bakabase.com", "bakabase-mirror.pages.dev")
# Markdown links/images and reference definitions, including one level of
# nested parentheses. Match the destination separately from its optional title.
DESTINATION = re.compile(
    r"(?:\]\(\s*|^ {0,3}\[[^\]^\n]+\]:[ \t]+)"
    r"(?:<([^>\n]+)>|((?:[^\s()<>]|\([^()\n]*\))+))",
    re.M,
)


class Document(HTMLParser):
    def __init__(self, text, markdown):
        super().__init__()
        self.links = set()
        self.anchors = set()
        if markdown:
            # Skip code examples and comments. Match both levels of a linked
            # image ([![alt](image)](page)) and named reference definitions.
            text = re.sub(r"(?ms)^ {0,3}(`{3,}|~{3,})[^\n]*\n.*?^ {0,3}\1[ \t]*$", "", text)
            text = re.sub(r"<!--[\s\S]*?-->", "", text)
            for heading in re.findall(r"(?m)^ {0,3}#{1,6}[ \t]+(.+)$", text):
                label = re.sub(r"\[(.*?)\]\(.*?\)|<[^>]+>", r"\1", heading)
                slug = re.sub(r"[^\w -]", "", unescape(label).strip().lower()).replace(" ", "-")
                anchor = slug
                suffix = 0
                while anchor in self.anchors:
                    suffix += 1
                    anchor = f"{slug}-{suffix}"
                self.anchors.add(anchor)
            text = re.sub(r"(?<!`)(`+)[^`\n]*?\1(?!`)", "", text)
            for match in DESTINATION.finditer(text):
                self.links.add(unescape(match[1] or match[2]))
        self.feed(text)
        self.close()

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name == "id" or (name == "name" and tag == "a"):
                self.anchors.add(value)
            if name in {"href", "src"} and value:
                self.links.add(value)


def check(root, tracked):
    docs = {}
    errors = []
    for name in sorted(tracked):
        if name not in READMES and not name.startswith("docs/"):
            continue
        file = root / name
        if file.is_symlink():
            # A Git symlink stores a path, not the target document.
            continue
        if file.suffix in {".md", ".html"}:
            docs[name] = Document(file.read_text(encoding="utf-8"), file.suffix == ".md")
        elif file.suffix == ".json":
            json.loads(file.read_text(encoding="utf-8"))
        elif file.suffix == ".svg":
            ElementTree.parse(file)

    for name, prefix in READMES.items():
        for host in SITES:
            homepage = f"https://{host}{prefix}"
            if name not in docs or homepage not in docs[name].links:
                errors.append(f"{name}: missing {homepage}")

    # Resolve cases exactly as committed, even on a case-insensitive checkout.
    targets = tracked | {str(parent) for name in tracked for parent in Path(name).parents}
    for name, doc in docs.items():
        for link in sorted(doc.links):
            url = urlsplit(link)
            if url.netloc or url.scheme:
                if url.hostname in SITES and url.scheme != "https":
                    errors.append(f"{name!r}: expected HTTPS for {link!r}")
                continue
            path = unquote(url.path)
            target = name
            if path:
                target = posixpath.normpath(posixpath.join(posixpath.dirname(name), path)).lstrip("/")
            if target not in targets:
                errors.append(f"{name!r}: untracked destination {link!r}")
            elif target in docs and url.fragment and unquote(url.fragment) not in docs[target].anchors:
                errors.append(f"{name!r}: unknown anchor {link!r}")
    return errors


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2]
    paths = subprocess.check_output(["git", "ls-files", "-z"], cwd=root)
    errors = check(root, set(os.fsdecode(paths).split("\0")) - {""})
    if errors:
        sys.exit("\n".join(errors))
    print("Verified README homepages, documentation links, anchors, SVG and JSON.")
