#!/usr/bin/env python3
"""Build, package, and index all 12 standalone Bakabase external .bkp plugins."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile

EXTERNAL_ROOT = Path(__file__).resolve().parents[1]
ENTRY_ROOT = EXTERNAL_ROOT / "Bakabase.Plugins.External"
API_VERSION = "1.0"
PLUGIN_VERSION = "2.5.1"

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


def projects_for(slug: str) -> list[Path]:
    entry = ENTRY_ROOT / slug / f"Bakabase.Plugins.External.{slug}.csproj"
    runtime = EXTERNAL_ROOT / "runtime" / slug / f"Bakabase.Integrations.{slug}.csproj"
    return [entry, runtime] if runtime.is_file() else [entry]


def build_plugin_dlls(projects: list[Path], workspace: Path, configuration: str) -> dict[str, Path]:
    # One restore/build graph per layer. A private build tree keeps concurrent
    # packing jobs independent and avoids changing any host build outputs.
    outputs = {}
    for layer in ("entries", "runtime"):
        group = [p for p in projects if (p.is_relative_to(ENTRY_ROOT)) == (layer == "entries")]
        if not group:
            continue
        solution = workspace / f"{layer}.slnx"
        root = ET.Element("Solution")
        for p in group:
            ET.SubElement(root, "Project", Path=p.as_posix())
        ET.ElementTree(root).write(solution, encoding="utf-8")
        artifacts = workspace / layer
        subprocess.run(
            ["dotnet", "build", str(solution), "--configuration", configuration,
             "--nologo", "--artifacts-path", str(artifacts),
             "-p:ShouldUnsetParentConfigurationAndPlatform=false"],
            cwd=EXTERNAL_ROOT.parent, check=True,
        )
        for p in group:
            name = p.with_suffix(".dll").name
            # Framework-specific projects may include the TFM in the output pivot.
            paths = list((artifacts / "bin" / p.stem).glob(f"*/{name}"))
            if len(paths) != 1:
                raise FileNotFoundError(f"Expected one {name} output, got {paths}")
            output = paths[0]
            if layer == "entries" and output.with_name("Bakabase.Plugin.Abstractions.dll").exists():
                raise RuntimeError(f"{name} unexpectedly copied the host plugin contract")
            outputs[name] = output
    return outputs


def prebuilt_dlls(path: Path, projects: list[Path]) -> dict[str, Path]:
    directory = path if path.is_dir() else path.parent
    outputs = {}
    for project in projects:
        filename = project.with_suffix(".dll").name
        candidate = directory / filename
        if not candidate.is_file():
            raise FileNotFoundError(f"Missing per-site assembly: {candidate}")
        outputs[filename] = candidate
    return outputs


def write_deterministic_entry(archive: zipfile.ZipFile, arcname: str, data: bytes) -> None:
    info = zipfile.ZipInfo(arcname, date_time=(2026, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    archive.writestr(info, data)


def pack_all(
    assemblies: dict[str, Path],
    specs: list[dict],
    out_dir: Path,
    version: str = PLUGIN_VERSION,
    public_key: str | None = None,
    base_download_url: str = "./",
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    hashes = set()
    packages: list[dict] = []

    normalized_prefix = base_download_url if base_download_url.endswith("/") else base_download_url + "/"

    for spec in specs:
        plugin_id = spec["id"]
        slug = plugin_id.split(".", 1)[1]
        files = {p.with_suffix(".dll").name: assemblies[p.with_suffix(".dll").name].read_bytes()
                 for p in projects_for(slug)}
        entry = f"Bakabase.Plugins.External.{slug}.dll"
        entry_hash = hashlib.sha256(files[entry]).digest()
        if entry_hash in hashes:
            raise ValueError(f"{entry} duplicates another plugin's assembly")
        hashes.add(entry_hash)
        for filename in ("ui.json", "icon.png"):
            asset = ENTRY_ROOT / slug / filename
            if asset.is_file():
                files[filename] = asset.read_bytes()
        manifest = {
            "id": plugin_id,
            "name": spec["name"],
            "localizedNames": spec["localizedNames"],
            "description": spec["description"],
            "localizedDescriptions": spec["localizedDescriptions"],
            "version": version,
            "apiVersion": API_VERSION,
            "runtimeKind": 1,
            "entryFile": entry,
            "entryType": spec["entryType"],
            "legacyBindings": spec["legacyBindings"],
        }
        integration = f"Bakabase.Integrations.{slug}.dll"
        if integration not in files:
            raise ValueError(f"Missing required package adapter {integration}")
        manifest["integrationFile"] = integration
        if "icon.png" in files:
            manifest["iconFile"] = "icon.png"
        if public_key:
            manifest["publicKey"] = public_key

        archive_name = f"{plugin_id}-{version}.bkp"
        archive_path = out_dir / archive_name
        manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

        with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            write_deterministic_entry(zf, "plugin.json", manifest_bytes)
            for name, content in files.items():
                write_deterministic_entry(zf, name, content)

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
        help="Directory containing pre-built per-site DLLs and their runtime assemblies",
    )
    parser.add_argument("--site", choices=[p["id"].split(".")[1] for p in PLUGINS],
                        action="append", help="Package only this site (repeat to select several)")
    parser.add_argument("--configuration", default="Release")
    parser.add_argument("--version", default=PLUGIN_VERSION)
    parser.add_argument("--public-key", help="Optional Base64 publisher public key for key pinning")
    parser.add_argument("--base-download-url", default="./")
    args = parser.parse_args()

    out_dir = args.out_dir.resolve()
    specs = [p for p in PLUGINS if not args.site or p["id"].split(".")[1] in args.site]
    projects = [path for p in specs for path in projects_for(p["id"].split(".")[1])]
    with tempfile.TemporaryDirectory(prefix="bkp-") as workspace:
        assemblies = (prebuilt_dlls(args.dll_path.resolve(), projects) if args.dll_path else
                      build_plugin_dlls(projects, Path(workspace), args.configuration))
        feed = pack_all(
            assemblies=assemblies,
            specs=specs,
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
