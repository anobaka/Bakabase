# Bakabase External Plugins (`plugins/`)

The 12 site packages build in this repository and ship separately from the Bakabase application. Each row produces its own `.bkp`.

| Plugin ID | Entry Type | Historical Slot Claims |
| --- | --- | --- |
| `bakabase.bangumi` | `Bakabase.Plugins.External.BangumiPlugin` | `Scope=1002`, `Enhancer=3`, `ThirdParty=4` |
| `bakabase.vndb` | `Bakabase.Plugins.External.VndbPlugin` | `ThirdParty=13` |
| `bakabase.bilibili` | `Bakabase.Plugins.External.BilibiliPlugin` | `ThirdParty=1` |
| `bakabase.pixiv` | `Bakabase.Plugins.External.PixivPlugin` | `Source=7`, `ThirdParty=3` |
| `bakabase.dlsite` | `Bakabase.Plugins.External.DLsitePlugin` | `Scope=1003`, `Enhancer=4`, `Source=3`, `ThirdParty=6` |
| `bakabase.exhentai` | `Bakabase.Plugins.External.ExHentaiPlugin` | `Scope=1001`, `Enhancer=2`, `Source=4`, `ThirdParty=2` |
| `bakabase.soulplus` | `Bakabase.Plugins.External.SoulPlusPlugin` | `ThirdParty=5` |
| `bakabase.av` | `Bakabase.Plugins.External.AvPlugin` | `Scope=1007`, `Enhancer=8` |
| `bakabase.fanbox` | `Bakabase.Plugins.External.FanboxPlugin` | `ThirdParty=7` |
| `bakabase.fantia` | `Bakabase.Plugins.External.FantiaPlugin` | `ThirdParty=8` |
| `bakabase.cien` | `Bakabase.Plugins.External.CienPlugin` | `ThirdParty=9` |
| `bakabase.patreon` | `Bakabase.Plugins.External.PatreonPlugin` | `ThirdParty=10` |

## Package layout

Each site owns one directory under `Bakabase.Plugins.External/` and a matching directory under `runtime/`.

- The entry assembly `Bakabase.Plugins.External.<slug>.dll` compiles against `Bakabase.Plugin.Abstractions`. The host supplies the single contract assembly at runtime.
- The `Bakabase.Integrations.<slug>.dll` contains native .NET adapters, including any site-specific controllers, clients and task implementations. These adapters compile against the matching Bakabase checkout and require a compatible installation. No host DLL is copied into a package.
- Each package carries its own `plugin.json`, [`ui.json`](WEB.md) and optional `icon.png`. A site that participates in the userscript embeds its own `userscript.js` in the entry assembly.
- The host discovers installed adapters before finalizing dependency injection and routes. Restart after installation, removal or replacement. Restart is also needed when enabling a package that was inactive at startup.

Install only packages from trusted publishers. The .NET loader isolates assembly resolution. Code in the package runs with the permissions of the server process.

## Upgrading preview installations

The old multi-site preview assembly (`Bakabase.Plugins.External.dll`) is no longer accepted. Install the matching 2.5.1 packages for the sites you use and restart the server. Keep the original data directory. Stable plugin IDs, account settings and past tasks are reused. A package's `integrationFile` must identify its own site adapter. Build the entry and adapter from the same checkout.

A fresh installation includes the two built-in plugins. Installing an external package adds its own controllers, task providers and UI declarations. Disabling it stops new dispatch. Re-enabling a package that was disabled at startup requires a restart. Stored values remain available through their separate visibility settings.

## Build and test

Run from the repository root with initialized submodules, Python 3.10 or later and a .NET 9 SDK supporting `.slnx` (9.0.200 or later). On the development Mac, use the repository scratch wrapper as documented in `.claude/rules/local-artifacts.md`.

```sh
python3 plugins/scripts/pack-bkp.py --out-dir plugins/dist
python3 plugins/scripts/pack-bkp.py --site bangumi --out-dir plugins/dist/bangumi
dotnet test src/tests/Bakabase.Modules.PluginHost.Tests/Bakabase.Modules.PluginHost.Tests.csproj
```

Repeat `--site` for a subset. The script writes the selected packages and two feed indexes with SHA-256 digests. `--base-download-url` sets the URL prefix. `--dll-path` takes a directory of pre-built, individually named DLLs, including each corresponding runtime adapter. Missing required binaries fail packaging.

The manual CI **packages** run also makes these files available as a separate workflow artifact. It does not add them to desktop downloads, the service image or any public feed.
