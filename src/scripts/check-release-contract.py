#!/usr/bin/env python3
"""Read-only product identity and actual publish-content release gates (no feed access)."""
import argparse
import json
from pathlib import Path
import plistlib
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[2]
PRODUCTS = {
    "unified": {"project": "Bakabase.App", "assembly": "Bakabase", "bundle": "com.anobaka.bakabase",
                "host": "src/apps/Bakabase.Service/Components/BakabaseHost.cs",
                "source": "src/apps/Bakabase.Service/Components/BakabaseUpdateSource.cs",
                "dataEnv": "BAKABASE_DATA_DIR", "updateEnv": "BAKABASE_UPDATE_URL",
                "dataFolder": "Bakabase", "windowsDataFolder": "Bakabase.AppData",
                "feed": "https://cdn-public.anobaka.com/app/bakabase/releases/",
                "buildJob": "build-app", "deployJob": "deploy-velopack", "artifact": "vpk-"},
}

# The removed thin client's identity. Nothing ships under it any more, and nothing may: its
# feed, AppData folder and executable are still on users' machines, so reusing any of them
# would hand an old install something that is not its own.
RETIRED_CLIENT = {"assembly": "Bakabase.Client",
                  "feed": "https://cdn-public.anobaka.com/app/bakabase-client/releases/"}

# External third-party site plugins live outside Bakabase.sln under top-level plugins/ and ship
# exclusively as standalone .bkp packages; Core hosts and neutral plugin layers must never link them.
FORBIDDEN_EXTERNAL_PLUGINS = ("Bakabase.Plugins.ThirdParty", "Bakabase.Plugins.External", "Bakabase.Integrations.")
# Historical enum names and persisted database entities remain readable. Detect
# executable site implementations even when someone compiles them into a host DLL.
SITE_IMPLEMENTATION = re.compile(
    rb"(?<![A-Za-z0-9_])(?:ExHentai|DLsite|Bilibili|BiliBili|Bangumi|Pixiv|Vndb|SoulPlus|"
    rb"Cien|Fanbox|Patreon|Fantia|Av|Javbus|Javdb|Javlibrary|Avsex|Avsox|Airav)"
    rb"(?:Client|Controller|Enhancer|CookieCaptureFlow|CookieValidator|(?:[A-Z][a-zA-Z]*)?Downloader(?:Helper)?|"
    rb"[A-Za-z]+Provider|IdentityLookup|Connector|AcquisitionService|QueryToGalleryActivity|EnqueueDownloadActivity)"
    rb"(?=\x00|[\s(:{<])")
SITE_ENDPOINT = re.compile(
    rb"https?://(?:[a-z0-9-]+\.)*(?:exhentai\.org|e-hentai\.org|dlsite\.com|pixiv\.net|fanbox\.cc|"
    rb"bilibili\.com|bgm\.tv|bangumi\.tv|north-plus\.net|south-plus\.net|soul-plus\.net|fantia\.jp|patreon\.com|"
    rb"ci-en\.(?:net|jp)|vndb\.org|javdb\.com|javbus\.com)(?=[/:?\s\x00\x22\x27]|$)", re.I)

FORBIDDEN_NEUTRAL_PLUGIN_LITERAL_RE = re.compile(
    r"(?i:\b(?:"
    r"exhentai|e-hentai|dlsite|soulplus|soul-plus|south-plus|north-plus|"
    r"javlibrary|javbus|javdb|dmm\.co|fantia|fanbox|ci-en|patreon|"
    r"pixiv|vndb|bangumi|bgm\.tv|bilibili"
    r")\b)|(?<![a-z])Cien(?![a-z])|(?<![A-Za-z])cien(?![A-Za-z])"
)
NEUTRAL_PLUGIN_PATHS = (
    "src/abstractions/Bakabase.Plugin.Abstractions",
    "src/modules/Bakabase.Modules.PluginHost",
    "src/plugins",
    "src/apps/Bakabase.Service/Controllers/PluginsController.cs",
    "src/apps/Bakabase.Service/Controllers/PlatformHoldingsController.cs",
    "src/web/src/components/PluginHost",
    "src/web/src/pages/plugins",
    "src/web/src/pages/platform-holdings",
    "src/web/src/stores/plugins.ts",
)
NEUTRAL_SCANNED_SUFFIXES = {".cs", ".csproj", ".ts", ".tsx", ".json"}


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def check_desktop_url_scheme(info):
    handlers = info.get("CFBundleURLTypes", [])
    require(any("bakabase" in handler.get("CFBundleURLSchemes", []) for handler in handlers),
            "macOS bundle is missing the bakabase desktop URL scheme")


def workflow_job(text, name):
    match = re.search(r"^  " + re.escape(name) + r":\s*\n(.*?)(?=^  [\w-]+:\s*\n|\Z)", text, re.M | re.S)
    require(match is not None, f"Missing workflow job {name}")
    return match.group(1)


def project_graph(project):
    seen, packages, pending = set(), set(), [project]
    while pending:
        path = pending.pop().resolve()
        if path in seen:
            continue
        seen.add(path)
        tree = ET.parse(path)
        packages.update(node.attrib["Include"] for node in tree.iter("PackageReference") if "Include" in node.attrib)
        pending.extend(path.parent / node.attrib["Include"].replace("\\", "/")
                       for node in tree.iter("ProjectReference"))
    return {path.stem for path in seen}, packages


def check_sources(root):
    build = (root / ".github/workflows/_build.yml").read_text(encoding="utf-8")
    deploy = (root / ".github/workflows/_deploy.yml").read_text(encoding="utf-8")
    release = (root / ".github/workflows/_release.yml").read_text(encoding="utf-8")
    profile = (root / "src/libs/Bakabase.Infrastructures/Bakabase.Infrastructures/Components/App/AppDataPathProfile.cs").read_text(encoding="utf-8")
    for role, product in PRODUCTS.items():
        directory = root / "src/apps" / product["project"]
        tree = ET.parse(directory / (product["project"] + ".csproj"))
        require(tree.findtext(".//AssemblyName") == product["assembly"], f"{role}: executable identity changed")
        with (directory / "Info.plist").open("rb") as stream:
            info = plistlib.load(stream)
            require(info["CFBundleIdentifier"] == product["bundle"], f"{role}: macOS bundle identity changed")
            require(info.get("CFBundleExecutable") == product["assembly"], f"{role}: macOS executable missing or incorrect")
            check_desktop_url_scheme(info)
        host = (root / product["host"]).read_text(encoding="utf-8")
        require(re.search(r'SingleInstanceId\s*=>\s*"' + re.escape(product["assembly"]) + r'"', host),
                f"{role}: single-instance identity changed")
        source = (root / product["source"]).read_text(encoding="utf-8")
        for key in ("updateEnv", "feed"):
            require('"' + product[key] + '"' in source, f"{role}: {key} changed")
        expected = r'\bAllInOne\s*=\s*new\(\s*"' + product["dataEnv"] + r'",\s*"' + re.escape(product["dataFolder"]) + r'",\s*"' + re.escape(product["windowsDataFolder"]) + r'"\s*\)'
        require(re.search(expected, profile), f"{role}: AppData profile changed")
        build_job = workflow_job(build, product["buildJob"])
        require(re.search(r"--packId\s+" + re.escape(product["assembly"]) + r"\s", build_job), f"{role}: pack ID changed")
        for executable in (product["assembly"], product["assembly"] + ".exe"):
            require(f'MAIN_EXE="{executable}"' in build_job, f"{role}: installer main executable changed")
        require(f'name: {product["artifact"]}${{{{ matrix.artifact }}}}' in build_job, f"{role}: build artifact identity changed")
        deploy_job = workflow_job(deploy, product["deployJob"])
        expected_prefix = product["feed"].replace("https://cdn-public.anobaka.com/", "oss://anobaka-public/")
        require(expected_prefix in deploy_job, f"{role}: published updater prefix changed")
        require(f'pattern: {product["artifact"]}*' in release, f"{role}: release artifact collection missing")
    retired_feed = RETIRED_CLIENT["feed"].replace("https://cdn-public.anobaka.com/", "oss://anobaka-public/")
    require(retired_feed not in deploy, "The removed thin client's updater feed appears in the deployment workflow")
    require("deploy-tampermonkey" not in deploy and "scripts/bakabase.user.js" not in deploy,
            "The userscript must ship inside the local package rather than being uploaded to OSS")
    require(not re.search(r"--packId\s+" + re.escape(RETIRED_CLIENT["assembly"]) + r"\s", build),
            "The removed thin client's pack ID appears in the build workflow")
    require("AppDataPathProfile.Client" not in (root / "src/apps/Bakabase.App/Program.cs").read_text(encoding="utf-8"),
            "The unified application must not select client AppData")
    projects, packages = project_graph(root / "src/apps/Bakabase.Service/Bakabase.Service.csproj")
    require(not any(name.startswith(("Bakabase.Client", "Bakabase.Remoting", "Bakabase.Shell") + FORBIDDEN_EXTERNAL_PLUGINS)
                    for name in projects),
            "Service transitively references a desktop/client host, the relay or an external third-party plugin project")
    require(not any(name.startswith(("Avalonia", "Yarp")) for name in packages), "Service transitively references desktop/client packages")
    projects, packages = project_graph(root / "src/apps/Bakabase.Remoting/Bakabase.Remoting.csproj")
    require(not any(name in ("Bakabase.Service", "Bakabase.Modules.Federation")
                    or name.startswith(("Bakabase.Shell", "Bakabase.Client") + FORBIDDEN_EXTERNAL_PLUGINS)
                    for name in projects),
            "The relay references a server host, the federation module, the shell, a client product or an external plugin")
    require(not any(name.startswith("Avalonia") for name in packages), "The relay references desktop UI packages")
    check_shell_graph(*project_graph(root / "src/apps/Bakabase.Shell/Bakabase.Shell.csproj"))
    check_unified_graph(project_graph(root / "src/apps/Bakabase.App/Bakabase.App.csproj")[0])
    check_plugin_boundary(root)
    return {"sourceIdentityChecks": "passed", "products": PRODUCTS}


def check_plugin_boundary(root):
    sln_path = root / "src/Bakabase.sln"
    if sln_path.is_file():
        sln_text = sln_path.read_text(encoding="utf-8")
        for forbidden in FORBIDDEN_EXTERNAL_PLUGINS:
            require(forbidden not in sln_text, f"Bakabase.sln must not include external plugin project {forbidden}")

    external_dir = root / "plugins"
    if external_dir.is_dir():
        for csproj in sorted(external_dir.rglob("*.csproj")):
            tree = ET.parse(csproj)
            for node in tree.iter("ProjectReference"):
                include = node.attrib.get("Include", "").replace("\\", "/")
                target_name = Path(include).stem
                require(target_name == "Bakabase.Plugin.Abstractions",
                        f"External plugin {csproj.name} references non-contract project {target_name}")
                private_val = (node.findtext("Private") or "").strip().lower()
                exclude_val = (node.findtext("ExcludeAssets") or "").strip().lower()
                require(private_val == "false" and "runtime" in exclude_val,
                        f"External plugin {csproj.name} must mark Bakabase.Plugin.Abstractions Private=false and ExcludeAssets=runtime")

    runtime = external_dir / "runtime"
    if runtime.is_dir():
        adapters = ET.parse(runtime / "Integration.props").findall(".//ProjectReference")
        require(len(adapters) == 1 and adapters[0].get("Private") == "false" and
                adapters[0].get("Include", "").endswith("/Bakabase.Service.csproj"),
                "Runtime adapters need exactly one compile-only host reference")
        for project in runtime.glob("*/*.csproj"):
            slug = project.parent.name
            require(project.stem == f"Bakabase.Integrations.{slug}" and
                    (external_dir / "Bakabase.Plugins.External" / slug / f"Bakabase.Plugins.External.{slug}.csproj").is_file(),
                    f"Unpaired site adapter {project.name}")

    for area in ("apps/Bakabase.Service", "apps/Bakabase.App", "plugins", "modules", "legacy", "abstractions"):
        for source in (root / "src" / area).rglob("*.cs"):
            if set(source.parts).intersection({"obj", "bin", "Migrations"}):
                continue
            for line in source.read_bytes().splitlines():
                if line.lstrip().startswith(b"//"):
                    continue
                declared = re.search(rb"\b(?:class|record)\s+([A-Za-z0-9_]+)", line)
                require(not declared or not SITE_IMPLEMENTATION.search(declared[1] + b" "),
                        f"Site implementation in host source {source.relative_to(root)}")
                require(not SITE_ENDPOINT.search(line), f"External site URL in host source {source.relative_to(root)}")

    for rel in NEUTRAL_PLUGIN_PATHS:
        target = root / rel
        require(target.exists(), f"Expected neutral plugin architecture path is missing: {rel}")
        files = [target] if target.is_file() else [
            p for p in sorted(target.rglob("*"))
            if p.is_file() and p.suffix in NEUTRAL_SCANNED_SUFFIXES and "bin" not in p.parts and "obj" not in p.parts
        ]
        for file_path in files:
            match = FORBIDDEN_NEUTRAL_PLUGIN_LITERAL_RE.search(file_path.read_text(encoding="utf-8"))
            require(match is None,
                    f"Neutral plugin path {file_path.relative_to(root)} contains forbidden third-party symbol '{match.group(0) if match else ''}'")


def check_shell_graph(projects, packages):
    """The shell talks to its host only through IShellHost and the optional contracts in
    Bakabase.Abstractions (IMainViewSwitcher among them): it never references a host — the Service,
    the relay, or a client product layer — nor the relay's proxy."""
    hosts = sorted(name for name in projects
                   if name in ("Bakabase.Service", "Bakabase.Modules.Federation")
                   or name.startswith(("Bakabase.Remoting", "Bakabase.Client") + FORBIDDEN_EXTERNAL_PLUGINS))
    require(not hosts, f"The shell references a host, relay or external plugin {hosts}")
    require(not any(name.startswith("Yarp") for name in packages), "The shell references the relay's proxy")


def check_unified_graph(projects):
    """The unified app composes the relay (Bakabase.Remoting) but never anything named
    Bakabase.Client*: that name belonged to the removed thin client's product layer."""
    require("Bakabase.Remoting" in projects, "The unified application no longer composes the relay")
    thin_client = sorted(name for name in projects if name.startswith("Bakabase.Client"))
    require(not thin_client, f"The unified application references thin-client projects {thin_client}")
    external_plugins = sorted(name for name in projects if name.startswith(FORBIDDEN_EXTERNAL_PLUGINS))
    require(not external_plugins, f"The unified application references external plugin projects {external_plugins}")


def check_publish(directory, role, require_web=False, require_userscript=False):
    require(directory.is_dir(), f"Publish directory missing: {directory}")
    names = {path.name for path in directory.rglob("*.dll")}
    dependencies = set()
    manifests = list(directory.glob("*.deps.json"))
    require(bool(manifests), "No .deps.json found; check an actual dotnet publish output")
    for path in manifests:
        dependencies.update(json.loads(path.read_text(encoding="utf-8-sig")).get("libraries", {}))
    required = {"server": {"Bakabase.Service.dll", "Bakabase.Modules.Federation.dll"},
                "unified": {"Bakabase.dll", "Bakabase.Shell.dll", "Bakabase.Service.dll", "Bakabase.Modules.Federation.dll",
                            "Bakabase.Remoting.dll"}}[role]
    # The unified app ships the relay, and YARP only as the relay's own dependency: YARP in a
    # package without Bakabase.Remoting.dll came from somewhere it does not belong. Checked
    # before the required set so that case is reported as what it is.
    forbidden = {"server": ("Bakabase.Client", "Bakabase.Remoting", "Bakabase.Shell", "Avalonia", "Yarp") + FORBIDDEN_EXTERNAL_PLUGINS,
                 "unified": ("Bakabase.Client",) + FORBIDDEN_EXTERNAL_PLUGINS
                            + (() if "Bakabase.Remoting.dll" in names else ("Yarp",))}[role]
    require(not any(name.startswith(forbidden) for name in names | dependencies),
            f"{role}: forbidden shipped dependency {sorted(name for name in names | dependencies if name.startswith(forbidden))}")
    require(required <= names, f"{role}: missing required assemblies {sorted(required - names)}")
    require(not any(directory.rglob("*.bkp")), "An external package is bundled with the host")
    for dll in directory.glob("Bakabase*.dll"):
        data = dll.read_bytes()
        match = SITE_IMPLEMENTATION.search(data)
        require(match is None, f"{role}: site implementation in {dll.name}: {match[0].decode() if match else ''}")
    for asset in (directory / "web").rglob("*.js"):
        require(not SITE_ENDPOINT.search(asset.read_bytes()), f"External site URL in shipped frontend {asset.name}")
    if require_web:
        require((directory / "web/index.html").is_file(), "Unified/server release requires the actual local frontend")
        require(any((directory / "web").rglob("*.js")), "Frontend directory has no built JavaScript")
    if require_userscript:
        userscript = directory / "scripts/bakabase.user.js"
        require(userscript.is_file(), "Release requires the bundled local userscript")
        content = userscript.read_text(encoding="utf-8")
        require(content.startswith("// ==UserScript==") and "// ==/UserScript==" in content,
                "Bundled userscript is missing valid UserScript metadata")
        require("cdn-public.anobaka.com" not in content,
                "Bundled userscript must not point back to the public CDN")
    for script in (directory / "scripts").glob("*.user.js"):
        require(not SITE_ENDPOINT.search(script.read_bytes()),
                f"Host userscript contains a packaged site: {script.name}")
    return {"role": role, "publish": str(directory), "assemblies": sorted(names),
            "dependencyCount": len(dependencies), "localFrontendChecked": require_web,
            "localUserscriptChecked": require_userscript, "passed": True}


def check_macos_portable(archive, role, version):
    require(role in PRODUCTS, "Only desktop products have macOS bundles")
    product = PRODUCTS[role]
    with zipfile.ZipFile(archive) as package:
        plists = [name for name in package.namelist() if re.fullmatch(r"[^/]+\.app/Contents/Info.plist", name)]
        require(len(plists) == 1, "Portable archive needs exactly one application bundle")
        info = plistlib.loads(package.read(plists[0]))
        require(info.get("CFBundleIdentifier") == product["bundle"], "Packaged macOS identity changed")
        require(info.get("CFBundleExecutable") == product["assembly"], "Packaged macOS executable missing or incorrect")
        require(info.get("CFBundlePackageType") == "APPL", "Portable bundle is not an application")
        check_desktop_url_scheme(info)
        core = version.split("-", 1)[0].split("+", 1)[0]
        require(info.get("CFBundleVersion") == core and info.get("CFBundleShortVersionString") == core,
                "Packaged macOS version differs from the release")
        require(info.get("CFBundleGetInfoString", "").endswith(" " + version), "Full release version missing from bundle")
        executable = plists[0].removesuffix("Info.plist") + "MacOS/" + product["assembly"]
        require(executable in package.namelist(), "Bundle executable is absent")
        entry = package.getinfo(executable)
        require((entry.external_attr >> 16) & 0o111, "Bundle executable has no execution permission")
        with package.open(entry) as stream:
            require(stream.read(4) in (b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf", b"\xca\xfe\xba\xbe", b"\xbe\xba\xfe\xca"),
                    "Bundle executable is not a Mach-O binary")
    return {"archive": str(archive), "role": role, "version": version, "passed": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--publish-dir", type=Path)
    parser.add_argument("--role", choices=("server", "unified"))
    parser.add_argument("--require-web", action="store_true")
    parser.add_argument("--require-userscript", action="store_true")
    parser.add_argument("--macos-portable-dir", type=Path)
    parser.add_argument("--version")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if bool(args.publish_dir) != bool(args.role):
        parser.error("--publish-dir and --role must be supplied together")
    if args.macos_portable_dir and (args.role not in PRODUCTS or not args.version):
        parser.error("--macos-portable-dir requires a desktop --role and --version")
    try:
        report = check_sources(args.root)
        if args.publish_dir:
            report["publish"] = check_publish(args.publish_dir, args.role, args.require_web, args.require_userscript)
        if args.macos_portable_dir:
            archives = list(args.macos_portable_dir.glob("*-Portable.zip"))
            require(len(archives) == 1, "Expected exactly one macOS portable archive")
            report["macosPortable"] = check_macos_portable(archives[0], args.role, args.version)
        if args.report:
            args.report.parent.mkdir(parents=True, exist_ok=True)
            args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0
    except (AssertionError, OSError, ValueError, ET.ParseError, zipfile.BadZipFile) as error:
        print(f"RELEASE CONTRACT FAILED: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
