#!/usr/bin/env python3
"""Build, package, and index all 12 standalone Bakabase external .bkp plugins."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

EXTERNAL_ROOT = Path(__file__).resolve().parents[1]
CSPROJ_PATH = EXTERNAL_ROOT / "Bakabase.Plugins.External/Bakabase.Plugins.External.csproj"
DLL_NAME = "Bakabase.Plugins.External.dll"
API_VERSION = "1.0"
PLUGIN_VERSION = "2.5.0"

PLUGINS: list[dict] = [
    {
        "id": "bakabase.bangumi",
        "name": "Bangumi",
        "localizedNames": {"zh-CN": "Bangumi 番组计划"},
        "description": "Anime, game, book, and music subject metadata enhancer and relation subscription provider.",
        "localizedDescriptions": {"zh-CN": "Bangumi 动画、游戏、书籍与音乐条目元数据增强与关联条目订阅插件。"},
        "entryType": "Bakabase.Plugins.External.BangumiPlugin",
        "legacyBindings": {
            "propertyValueScope": 1002,
            "enhancerId": 3,
            "thirdPartyId": 4,
            "legacyOptionsJsonKey": "Bangumi",
        },
    },
    {
        "id": "bakabase.vndb",
        "name": "VNDB",
        "localizedNames": {"zh-CN": "VNDB 视觉小说数据库"},
        "description": "Visual Novel Database (VNDB) identity resolver and series/developer release subscriptions.",
        "localizedDescriptions": {"zh-CN": "VNDB 视觉小说身份解析与系列/开发商新作订阅插件。"},
        "entryType": "Bakabase.Plugins.External.VndbPlugin",
        "legacyBindings": {
            "thirdPartyId": 13,
        },
    },
    {
        "id": "bakabase.bilibili",
        "name": "Bilibili",
        "localizedNames": {"zh-CN": "哔哩哔哩 (Bilibili)"},
        "description": "Bilibili favorites downloader with DASH video/audio stream muxing.",
        "localizedDescriptions": {"zh-CN": "哔哩哔哩收藏夹视频下载与音视频流自动混流插件。"},
        "entryType": "Bakabase.Plugins.External.BilibiliPlugin",
        "legacyBindings": {
            "thirdPartyId": 1,
            "legacyOptionsJsonKey": "Bilibili",
        },
    },
    {
        "id": "bakabase.pixiv",
        "name": "Pixiv",
        "localizedNames": {"zh-CN": "Pixiv"},
        "description": "Pixiv illustration/ugoira downloader, following feed subscription, and artwork identity lookup.",
        "localizedDescriptions": {"zh-CN": "Pixiv 插画/动图下载、关注画师新作订阅与作品身份解析插件。"},
        "entryType": "Bakabase.Plugins.External.PixivPlugin",
        "legacyBindings": {
            "resourceSource": 7,
            "thirdPartyId": 3,
            "legacyOptionsJsonKey": "Pixiv",
        },
    },
    {
        "id": "bakabase.dlsite",
        "name": "DLsite",
        "localizedNames": {"zh-CN": "DLsite"},
        "description": "DLsite purchased library synchronization, work metadata enhancer, archive extraction, and circle subscriptions.",
        "localizedDescriptions": {"zh-CN": "DLsite 已购作品库同步、作品元数据增强、分卷下载解压与社团新作订阅插件。"},
        "entryType": "Bakabase.Plugins.External.DLsitePlugin",
        "legacyBindings": {
            "propertyValueScope": 1003,
            "enhancerId": 4,
            "resourceSource": 3,
            "thirdPartyId": 6,
            "legacyOptionsJsonKey": "DLsite",
            "legacyHoldingTable": "DLsiteWorks",
        },
    },
    {
        "id": "bakabase.exhentai",
        "name": "ExHentai",
        "localizedNames": {"zh-CN": "ExHentai"},
        "description": "ExHentai gallery enhancer, favorites holdings, torrent/archive acquisition, downloader, subscriptions, workflows, and userscript.",
        "localizedDescriptions": {"zh-CN": "ExHentai 画廊元数据增强、收藏库同步、种子/归档获取、下载器、订阅、工作流与油猴脚本集成插件。"},
        "entryType": "Bakabase.Plugins.External.ExHentaiPlugin",
        "legacyBindings": {
            "propertyValueScope": 1001,
            "enhancerId": 2,
            "resourceSource": 4,
            "thirdPartyId": 2,
            "legacyOptionsJsonKey": "ExHentai",
            "legacyHoldingTable": "ExHentaiGalleries",
        },
    },
    {
        "id": "bakabase.soulplus",
        "name": "SoulPlus",
        "localizedNames": {"zh-CN": "南+ (SoulPlus)"},
        "description": "SoulPlus forum thread parser, SP-locked section detector, search subscription, and userscript integration.",
        "localizedDescriptions": {"zh-CN": "南+ 论坛帖子解析、SP 隐藏区块识别、搜索订阅与油猴脚本插件。"},
        "entryType": "Bakabase.Plugins.External.SoulPlusPlugin",
        "legacyBindings": {
            "thirdPartyId": 5,
            "legacyOptionsJsonKey": "SoulPlus",
        },
    },
    {
        "id": "bakabase.av",
        "name": "AV Multi-Source Scraper",
        "localizedNames": {"zh-CN": "AV 多源元数据刮削器"},
        "description": "Aggregated 20-site AV/JAV product code metadata enhancer and per-source diagnostic tester.",
        "localizedDescriptions": {"zh-CN": "聚合 20 个数据源的番号元数据增强与单源连通性诊断插件。"},
        "entryType": "Bakabase.Plugins.External.AvPlugin",
        "legacyBindings": {
            "propertyValueScope": 1007,
            "enhancerId": 8,
            "legacyOptionsJsonKey": "AvSource",
        },
    },
    {
        "id": "bakabase.fanbox",
        "name": "PIXIV FANBOX",
        "localizedNames": {"zh-CN": "PIXIV FANBOX"},
        "description": "PIXIV FANBOX creator post attachment downloader (creator archive, following feed, and single post).",
        "localizedDescriptions": {"zh-CN": "PIXIV FANBOX 创作者投稿与附件批量下载插件（支持指定创作者、关注列表与单篇投稿）。"},
        "entryType": "Bakabase.Plugins.External.FanboxPlugin",
        "legacyBindings": {
            "thirdPartyId": 7,
            "legacyOptionsJsonKey": "Fanbox",
        },
    },
    {
        "id": "bakabase.fantia",
        "name": "Fantia",
        "localizedNames": {"zh-CN": "Fantia"},
        "description": "Fantia creator post attachment downloader (creator archive, following feed, and single post).",
        "localizedDescriptions": {"zh-CN": "Fantia 创作者投稿与附件批量下载插件（支持指定创作者、关注列表与单篇投稿）。"},
        "entryType": "Bakabase.Plugins.External.FantiaPlugin",
        "legacyBindings": {
            "thirdPartyId": 8,
            "legacyOptionsJsonKey": "Fantia",
        },
    },
    {
        "id": "bakabase.cien",
        "name": "Ci-en",
        "localizedNames": {"zh-CN": "Ci-en"},
        "description": "Ci-en creator post attachment downloader (creator archive, following feed, and single post).",
        "localizedDescriptions": {"zh-CN": "Ci-en 创作者投稿与附件批量下载插件（支持指定创作者、关注列表与单篇投稿）。"},
        "entryType": "Bakabase.Plugins.External.CienPlugin",
        "legacyBindings": {
            "thirdPartyId": 9,
            "legacyOptionsJsonKey": "Cien",
        },
    },
    {
        "id": "bakabase.patreon",
        "name": "Patreon",
        "localizedNames": {"zh-CN": "Patreon"},
        "description": "Patreon creator post attachment downloader (creator archive, following feed, and single post).",
        "localizedDescriptions": {"zh-CN": "Patreon 创作者投稿与附件批量下载插件（支持指定创作者、关注列表与单篇投稿）。"},
        "entryType": "Bakabase.Plugins.External.PatreonPlugin",
        "legacyBindings": {
            "thirdPartyId": 10,
            "legacyOptionsJsonKey": "Patreon",
        },
    },
]


def build_plugin_dll(configuration: str) -> Path:
    cmd = [
        "dotnet",
        "build",
        str(CSPROJ_PATH),
        "-c",
        configuration,
        "--nologo",
    ]
    subprocess.run(cmd, check=True)
    build_out = CSPROJ_PATH.parent / "bin" / configuration / "net9.0"
    dll_path = build_out / DLL_NAME
    if not dll_path.is_file():
        raise FileNotFoundError(f"Expected compiled plugin assembly at {dll_path}")
    forbidden_host_dll = build_out / "Bakabase.Plugin.Abstractions.dll"
    if forbidden_host_dll.exists():
        raise RuntimeError(
            "Bakabase.Plugin.Abstractions.dll was copied into plugin output; "
            "ensure <Private>false</Private> and <ExcludeAssets>runtime</ExcludeAssets> are set."
        )
    return dll_path


def write_deterministic_entry(archive: zipfile.ZipFile, arcname: str, data: bytes) -> None:
    info = zipfile.ZipInfo(arcname, date_time=(2026, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    archive.writestr(info, data)


def pack_all(
    dll_path: Path,
    out_dir: Path,
    version: str = PLUGIN_VERSION,
    public_key: str | None = None,
    base_download_url: str = "./",
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    dll_bytes = dll_path.read_bytes()
    packages: list[dict] = []

    normalized_prefix = base_download_url if base_download_url.endswith("/") else base_download_url + "/"

    for spec in PLUGINS:
        plugin_id = spec["id"]
        manifest = {
            "id": plugin_id,
            "name": spec["name"],
            "localizedNames": spec["localizedNames"],
            "description": spec["description"],
            "localizedDescriptions": spec["localizedDescriptions"],
            "version": version,
            "apiVersion": API_VERSION,
            "runtimeKind": 1,
            "entryFile": DLL_NAME,
            "entryType": spec["entryType"],
            "legacyBindings": spec["legacyBindings"],
        }
        if public_key:
            manifest["publicKey"] = public_key

        archive_name = f"{plugin_id}-{version}.bkp"
        archive_path = out_dir / archive_name
        manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

        with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            write_deterministic_entry(zf, "plugin.json", manifest_bytes)
            write_deterministic_entry(zf, DLL_NAME, dll_bytes)

        sha256_hex = hashlib.sha256(archive_path.read_bytes()).hexdigest()
        feed_entry = {
            "id": plugin_id,
            "name": spec["name"],
            "description": spec["description"],
            "version": version,
            "apiVersion": API_VERSION,
            "runtimeKind": 1,
            "downloadUrl": f"{normalized_prefix}{archive_name}",
            "sha256": sha256_hex,
        }
        if public_key:
            feed_entry["publicKey"] = public_key
        packages.append(feed_entry)

    feed_index = {
        "schemaVersion": 1,
        "name": "Bakabase External Third-Party Plugins",
        "packages": packages,
    }
    for index_name in ("index.json", "index.min.json"):
        (out_dir / index_name).write_text(
            json.dumps(feed_index, ensure_ascii=False, indent=2 if index_name == "index.json" else None) + "\n",
            encoding="utf-8",
        )
    return feed_index


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=EXTERNAL_ROOT / "dist",
        help="Destination directory for .bkp archives and index.json / index.min.json",
    )
    parser.add_argument(
        "--dll-path",
        type=Path,
        help="Optional pre-built Bakabase.Plugins.External.dll path (skips dotnet build when set)",
    )
    parser.add_argument("--configuration", default="Release")
    parser.add_argument("--version", default=PLUGIN_VERSION)
    parser.add_argument("--public-key", help="Optional Base64 publisher public key for key pinning")
    parser.add_argument("--base-download-url", default="./")
    args = parser.parse_args()

    out_dir = args.out_dir.resolve()
    if args.dll_path:
        dll_path = args.dll_path.resolve()
    else:
        dll_path = build_plugin_dll(args.configuration)

    feed = pack_all(
        dll_path=dll_path,
        out_dir=out_dir,
        version=args.version,
        public_key=args.public_key,
        base_download_url=args.base_download_url,
    )
    print(
        json.dumps(
            {
                "outputDirectory": str(out_dir),
                "packageCount": len(feed["packages"]),
                "packages": [
                    {"id": p["id"], "version": p["version"], "sha256": p["sha256"]}
                    for p in feed["packages"]
                ],
            },
            indent=2,
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
