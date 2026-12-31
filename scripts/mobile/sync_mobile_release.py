#!/usr/bin/env python3
"""Ensure canonical mobile-v{version} GitHub releases stay mirrored and verifiable.

Every mobile distribution path — standalone `mobile-release.yml` and desktop
`deploy.yml` when mobile changed — calls this script so that:

1. A scannable Android arm64-v8a QR code PNG is generated and uploaded next to
   the release assets and mirrored to OSS.
2. Every mobile version has a canonical `mobile-v{version}` GitHub Release
   carrying the exact same packages as `cdn-public.anobaka.com/app/bakabase-mobile/archives/{version}/`.
   That 1:1 path-to-tag contract lets Aliyun CDN redirect non-mainland-China
   downloads to `https://github.com/<owner>/<repo>/releases/download/mobile-v{version}/{file}`
   just like desktop releases.
3. Every package's anonymous GitHub download URL is verified with an HTTP range
   request before OSS upload and manifest publication advertise the version.

Stdlib only — runs on a bare GitHub Actions runner alongside `gh` and `curl`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from generate_qr_png import write_qr_png
from mobile_changelog import render_changelog_block, resolve_mobile_changelog
from mobile_releases import ASSET_RE, CDN_BASE, SIDESTORE_SOURCE_URL

VERSION_RE = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+(?:-(?:alpha|beta|rc)(?:\.[0-9]+)?)?$")


def qr_asset_name(version: str) -> str:
    return f"bakabase-mobile-{version}-android-arm64-qr.png"


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def is_prerelease(version: str) -> bool:
    lower = version.lower()
    return "beta" in lower or "rc" in lower or "alpha" in lower


def find_primary_android_apk(dist_dir: Path, version: str) -> Path | None:
    preferred = dist_dir / f"bakabase-mobile-{version}-android-arm64-v8a.apk"
    if preferred.is_file():
        return preferred
    apks = sorted(p for p in dist_dir.iterdir() if p.is_file() and p.name.endswith(".apk"))
    return apks[0] if apks else None


def generate_dist_qr(dist_dir: Path, version: str) -> Path | None:
    apk = find_primary_android_apk(dist_dir, version)
    if apk is None:
        return None
    cdn_url = f"{CDN_BASE}/archives/{version}/{apk.name}"
    return write_qr_png(cdn_url, dist_dir / qr_asset_name(version))


def compose_mobile_notes(
    repo: str,
    version: str,
    files: list[Path],
    *,
    qr_file: Path | None = None,
    changelog: dict[str, list[str]] | None = None,
) -> str:
    tag = f"mobile-v{version}"
    cdn_base = f"{CDN_BASE}/archives/{version}"
    gh_base = f"https://github.com/{repo}/releases/download/{tag}"

    lines = [
        f"## Bakabase Mobile {version}",
        "",
        "Works standalone on your phone or paired with a Bakabase desktop / NAS server.",
        "可作为独立移动端媒体库节点使用，也可与电脑或 NAS 上的 Bakabase 服务配对管理。",
        "",
    ]

    changelog_block = render_changelog_block(changelog)
    if changelog_block:
        lines.extend([changelog_block, ""])

    if qr_file is not None:
        qr_url = f"{gh_base}/{qr_file.name}"
        apk = next((f for f in files if f.name.endswith("android-arm64-v8a.apk")), None)
        apk_link = f"{cdn_base}/{apk.name}" if apk else cdn_base
        lines.extend(
            [
                "### Scan to Download (Android arm64-v8a) / 安卓扫码下载",
                "",
                f"![Scan to download Bakabase Mobile {version} Android arm64-v8a]({qr_url})",
                "",
                f"- Direct link / 直链：[arm64-v8a APK]({apk_link})",
                "- Tip: In-app updates are available under **Devices → Check for updates** (**设备 → 检查应用更新**).",
                "",
            ]
        )

    lines.extend(
        [
            "### Downloads / 下载地址",
            "",
            "> Mainland China uses Aliyun CDN directly; overseas users can use either link or the GitHub Assets below.",
            "> 中国大陆优先使用阿里云 CDN；海外用户也可从下方 GitHub 镜像或 Assets 下载。",
            "",
            "| File / 文件 | Aliyun CDN / 阿里云 CDN | GitHub Mirror / GitHub 镜像 |",
            "|---|---|---|",
        ]
    )

    for path in sorted(files, key=lambda p: p.name):
        if not ASSET_RE.match(path.name):
            continue
        lines.append(
            f"| `{path.name}` | [Download / 下载]({cdn_base}/{path.name}) | [Download / 下载]({gh_base}/{path.name}) |"
        )

    lines.extend(
        [
            "",
            "### iOS (SideStore)",
            "",
            "Add this source in SideStore to install and receive updates automatically (unsigned IPA, signed on-device with your own Apple ID):",
            "在 SideStore 中添加以下源即可安装并自动获取后续更新（IPA 未签名，由 SideStore 在设备上使用你的 Apple ID 签名）：",
            "",
            f"    {SIDESTORE_SOURCE_URL}",
            "",
            "Free Apple IDs are limited to 3 sideloaded apps and 7-day resigning (SideStore refreshes automatically on the same Wi-Fi).",
            "免费 Apple ID 有 3 个应用与 7 天重签限制（SideStore 可在同一 Wi-Fi 下自动续签）。",
            "",
        ]
    )
    return "\n".join(lines)


def compose_desktop_mobile_section(
    repo: str,
    version: str,
    files: list[Path],
    *,
    qr_file: Path | None = None,
) -> str:
    tag = f"mobile-v{version}"
    cdn_base = f"{CDN_BASE}/archives/{version}"
    gh_base = f"https://github.com/{repo}/releases/download/{tag}"

    lines = [
        f"#### Mobile App / 移动端 (`v{version}`)",
        "",
        "This release includes updated mobile packages: Android APKs (`arm64-v8a` for most phones) and an unsigned iOS IPA for SideStore.",
        "本次发布包含更新的移动端安装包：Android APK（大多数手机选 `arm64-v8a`）与供 SideStore 使用的未签名 iOS IPA。",
        "",
    ]

    if qr_file is not None:
        qr_url = f"{gh_base}/{qr_file.name}"
        lines.extend(
            [
                f"![Scan to download Bakabase Mobile {version} Android arm64-v8a]({qr_url})",
                "",
            ]
        )

    lines.extend(
        [
            "| Package / 安装包 | Aliyun CDN / 阿里云 CDN | GitHub |",
            "|---|---|---|",
        ]
    )
    for path in sorted(files, key=lambda p: p.name):
        if not ASSET_RE.match(path.name):
            continue
        lines.append(
            f"| `{path.name}` | [Download / 下载]({cdn_base}/{path.name}) | [Download / 下载]({gh_base}/{path.name}) |"
        )
    lines.extend(
        [
            "",
            f"- SideStore source / iOS SideStore 源：`{SIDESTORE_SOURCE_URL}`",
            "",
        ]
    )
    return "\n".join(lines)


def fetch_release_or_none(repo: str, tag: str) -> dict | None:
    proc = subprocess.run(
        ["gh", "api", f"repos/{repo}/releases/tags/{tag}"],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        return None
    data = json.loads(proc.stdout)
    if data.get("draft"):
        raise ValueError(f"Release {tag} is a draft; publish or delete it first")
    return data


def files_to_upload(files: list[Path], existing_assets: dict[str, dict]) -> list[Path]:
    pending: list[Path] = []
    for path in files:
        asset = existing_assets.get(path.name)
        size = path.stat().st_size
        digest = "sha256:" + sha256_of(path)
        if (
            asset
            and asset.get("state") == "uploaded"
            and asset.get("size") == size
            and asset.get("digest") == digest
        ):
            continue
        pending.append(path)
    return pending


def verify_public_downloads(repo: str, tag: str, files: list[Path]) -> None:
    for path in files:
        url = f"https://github.com/{repo}/releases/download/{tag}/{path.name}"
        subprocess.run(
            [
                "curl",
                "--fail",
                "--silent",
                "--show-error",
                "--location",
                "--proto-redir",
                "=https",
                "--retry",
                "4",
                "--retry-all-errors",
                "--max-time",
                "45",
                "--range",
                "0-0",
                "--max-filesize",
                "1",
                "--output",
                os.devnull,
                url,
            ],
            check=True,
        )
        print(f"Verified anonymous GitHub redirect target: {path.name}")


def sync_canonical_release(
    repo: str,
    version: str,
    dist_dir: Path,
    *,
    target_commitish: str | None = None,
    notes_file: Path | None = None,
) -> None:
    if not VERSION_RE.fullmatch(version):
        raise ValueError(f"Unsupported mobile version: {version}")

    tag = f"mobile-v{version}"
    qr_file = generate_dist_qr(dist_dir, version)
    package_files = sorted(p for p in dist_dir.iterdir() if p.is_file() and ASSET_RE.match(p.name))
    if not package_files:
        raise ValueError(f"No mobile packages found in {dist_dir}")

    upload_candidates = list(package_files)
    if qr_file is not None and qr_file.is_file():
        upload_candidates.append(qr_file)

    changelog = resolve_mobile_changelog(version, target_ref=target_commitish)
    notes = compose_mobile_notes(repo, version, package_files, qr_file=qr_file, changelog=changelog)
    if notes_file is not None:
        notes_file.parent.mkdir(parents=True, exist_ok=True)
        notes_file.write_text(notes, encoding="utf-8")

    for attempt in range(1, 4):
        existing = fetch_release_or_none(repo, tag)
        try:
            if existing is None:
                cmd = [
                    "gh",
                    "release",
                    "create",
                    tag,
                    "--repo",
                    repo,
                    "--title",
                    tag,
                    "--latest=false",
                    "--notes",
                    notes,
                ]
                if target_commitish:
                    cmd.extend(["--target", target_commitish])
                if is_prerelease(version):
                    cmd.append("--prerelease")
                cmd.extend(str(p) for p in upload_candidates)
                subprocess.run(cmd, check=True, timeout=180)
            else:
                assets_by_name = {a["name"]: a for a in existing.get("assets", [])}
                pending = files_to_upload(upload_candidates, assets_by_name)
                if pending:
                    subprocess.run(
                        [
                            "gh",
                            "release",
                            "upload",
                            tag,
                            "--repo",
                            repo,
                            "--clobber",
                            *(str(p) for p in pending),
                        ],
                        check=True,
                        timeout=180,
                    )
            break
        except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as exc:
            if attempt >= 3:
                raise
            print(
                f"::warning::Mobile release upload timed out/failed on attempt {attempt}/3 ({exc}); retrying...",
                file=sys.stderr,
                flush=True,
            )
            time.sleep(3 * attempt)

    verify_public_downloads(repo, tag, upload_candidates)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_notes = sub.add_parser("compose-notes", help="Generate QR PNG and write Markdown release notes")
    p_notes.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "anobaka/Bakabase"))
    p_notes.add_argument("--version", required=True)
    p_notes.add_argument("--dist", required=True)
    p_notes.add_argument("--out", required=True)
    p_notes.add_argument("--mode", choices=("mobile", "desktop"), default="mobile")

    p_sync = sub.add_parser("sync", help="Ensure canonical mobile-v{version} GitHub Release exists and is verified")
    p_sync.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "anobaka/Bakabase"))
    p_sync.add_argument("--version", required=True)
    p_sync.add_argument("--dist", required=True)
    p_sync.add_argument("--target", default=None)

    args = parser.parse_args()
    dist_dir = Path(args.dist)

    if args.cmd == "compose-notes":
        if not VERSION_RE.fullmatch(args.version):
            parser.error(f"Unsupported mobile version: {args.version}")
        qr_file = generate_dist_qr(dist_dir, args.version)
        files = sorted(p for p in dist_dir.iterdir() if p.is_file() and ASSET_RE.match(p.name))
        changelog = resolve_mobile_changelog(args.version) if args.mode == "mobile" else None
        text = (
            compose_desktop_mobile_section(args.repo, args.version, files, qr_file=qr_file)
            if args.mode == "desktop"
            else compose_mobile_notes(args.repo, args.version, files, qr_file=qr_file, changelog=changelog)
        )
        Path(args.out).write_text(text, encoding="utf-8")
        print(f"wrote {args.out} (qr={qr_file.name if qr_file else 'none'})")
        return 0

    sync_canonical_release(args.repo, args.version, dist_dir, target_commitish=args.target)
    return 0


if __name__ == "__main__":
    sys.exit(main())
