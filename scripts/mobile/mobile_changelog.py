"""Bilingual mobile release-notes helpers shared by sync, manifest, and SideStore scripts.

Priority for resolving a mobile release's user-facing change bullets:
1. Optional hand-written file at `.github/release-notes/mobile-{version}.md`.
2. Fallback: recent commits touching `src/apps/mobile/` since the previous `mobile-v*` tag.

The rendered section is wrapped in HTML comments inside the canonical `mobile-v{version}`
GitHub release body so `build_mobile_manifest.py` and `build_sidestore_source.py` extract
only the real change items and never scrape QR codes or download tables.

Stdlib only.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

CHANGELOG_START = "<!-- mobile-changelog:start -->"
CHANGELOG_END = "<!-- mobile-changelog:end -->"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_HEADING_RE = re.compile(r"^#{1,6}\s+(.*)$")
_BULLET_RE = re.compile(r"^\s*[-*•]\s+(.+?)\s*$")
_CONVENTIONAL_PREFIX_RE = re.compile(
    r"^(?P<type>feat|fix|perf|refactor|ui|ux|style|docs|chore|ci|build|test)(?:\([^)]+\))?!?:\s*",
    re.IGNORECASE,
)
_SKIP_TYPES = {"ci", "test", "chore", "build", "style", "docs"}
_MAX_AUTO_ITEMS = 10


def _has_cjk(text: str) -> bool:
    return bool(_CJK_RE.search(text))


def _heading_lang(heading: str) -> str | None:
    lower = heading.strip().lower()
    if any(k in lower for k in ("中文", "zh", "更新内容", "亮点", "新功能", "改进", "修复")):
        if not any(k in lower for k in ("english", "what's new", "highlights")):
            return "zh"
    if any(k in lower for k in ("english", "highlights", "what's new", "changes", "changelog")):
        if not _has_cjk(heading):
            return "en"
    return None


def parse_bilingual_markdown(text: str) -> dict[str, list[str]]:
    """Parses optional bilingual bullets from Markdown into `{'zh': [...], 'en': [...]}`."""
    zh: list[str] = []
    en: list[str] = []
    current_lang: str | None = None

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        heading_match = _HEADING_RE.match(line)
        if heading_match:
            detected = _heading_lang(heading_match.group(1))
            if detected is not None:
                current_lang = detected
            continue

        bullet_match = _BULLET_RE.match(raw_line)
        if not bullet_match:
            continue
        item = bullet_match.group(1).strip()
        if not item:
            continue

        target = current_lang or ("zh" if _has_cjk(item) else "en")
        bucket = zh if target == "zh" else en
        if item not in bucket:
            bucket.append(item)

    return {"zh": zh, "en": en}


def _collect_git_mobile_bullets(
    repo_root: Path,
    version: str,
    target_ref: str | None = None,
) -> list[str]:
    ref = target_ref or "HEAD"
    current_tag = f"mobile-v{version}"

    try:
        tags_proc = subprocess.run(
            ["git", "tag", "--list", "mobile-v*", "--sort=-creatordate", "--merged", ref],
            cwd=repo_root,
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return []

    prev_tag = None
    if tags_proc.returncode == 0:
        for line in tags_proc.stdout.splitlines():
            tag = line.strip()
            if tag and tag != current_tag:
                prev_tag = tag
                break

    rev_range = f"{prev_tag}..{ref}" if prev_tag else ref
    log_cmd = [
        "git",
        "log",
        rev_range,
        "--no-merges",
        f"-n{_MAX_AUTO_ITEMS * 3}",
        "--pretty=format:%s",
        "--",
        "src/apps/mobile",
    ]
    try:
        log_proc = subprocess.run(
            log_cmd,
            cwd=repo_root,
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return []

    if log_proc.returncode != 0:
        return []

    items: list[str] = []
    for raw_subject in log_proc.stdout.splitlines():
        subject = raw_subject.strip()
        if not subject:
            continue
        match = _CONVENTIONAL_PREFIX_RE.match(subject)
        if match:
            commit_type = match.group("type").lower()
            if commit_type in _SKIP_TYPES:
                continue
            subject = subject[match.end() :].strip()
        if not subject:
            continue
        # Capitalize first ASCII letter for clean bullet display.
        if subject[0].isascii() and subject[0].islower():
            subject = subject[0].upper() + subject[1:]
        if subject not in items:
            items.append(subject)
        if len(items) >= _MAX_AUTO_ITEMS:
            break

    return items


def resolve_mobile_changelog(
    version: str,
    *,
    repo_root: Path | None = None,
    target_ref: str | None = None,
) -> dict[str, list[str]]:
    """Resolves `{'zh': [...], 'en': [...]}` change bullets for a mobile release."""
    root = repo_root or Path(__file__).resolve().parents[2]
    notes_path = root / ".github" / "release-notes" / f"mobile-{version}.md"
    if notes_path.is_file():
        parsed = parse_bilingual_markdown(notes_path.read_text(encoding="utf-8"))
        if parsed["zh"] or parsed["en"]:
            return parsed

    auto_items = _collect_git_mobile_bullets(root, version, target_ref=target_ref)
    if not auto_items:
        return {"zh": [], "en": []}

    zh = [item for item in auto_items if _has_cjk(item)]
    en = [item for item in auto_items if not _has_cjk(item)]
    return {"zh": zh, "en": en}


def render_changelog_block(notes: dict[str, list[str]] | None) -> str:
    """Renders the delimited Markdown block embedded into a `mobile-v*` release body."""
    if not notes:
        return ""
    zh = [item.strip() for item in notes.get("zh", []) if item and item.strip()]
    en = [item.strip() for item in notes.get("en", []) if item and item.strip()]
    if not zh and not en:
        return ""

    lines = [
        CHANGELOG_START,
        "### 更新内容 / What's New",
        "",
    ]
    if zh:
        lines.append("#### 中文")
        lines.extend(f"- {item}" for item in zh)
        lines.append("")
    if en:
        lines.append("#### English")
        lines.extend(f"- {item}" for item in en)
        lines.append("")
    lines.append(CHANGELOG_END)
    return "\n".join(lines)


def extract_changelog_from_body(body: str | None) -> dict[str, list[str]]:
    """Extracts `{'zh': [...], 'en': [...]}` from a GitHub release body."""
    if not body:
        return {"zh": [], "en": []}
    start = body.find(CHANGELOG_START)
    if start < 0:
        return {"zh": [], "en": []}
    end = body.find(CHANGELOG_END, start + len(CHANGELOG_START))
    if end < 0:
        return {"zh": [], "en": []}
    block = body[start + len(CHANGELOG_START) : end]
    return parse_bilingual_markdown(block)


def format_sidestore_notes(body: str | None, version: str) -> str:
    """Formats clean release notes text for SideStore's `localizedDescription`."""
    notes = extract_changelog_from_body(body)
    parts: list[str] = []
    if notes["en"]:
        parts.append("\n".join(f"• {item}" for item in notes["en"]))
    if notes["zh"]:
        parts.append("\n".join(f"• {item}" for item in notes["zh"]))
    if parts:
        return "\n\n".join(parts)
    return f"Bakabase Mobile {version}"
