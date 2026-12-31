# Bakabase External Plugins (`plugins/`)

This directory houses the **12 standalone external `.bkp` site plugins** decoupled from `Bakabase.sln` and shipped outside Core release artifacts:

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

## Isolation Guarantees

1. **Zero Host Business References**: `Bakabase.Plugins.External.csproj` compiles strictly against `Bakabase.Plugin.Abstractions` with `<Private>false</Private>` and `<ExcludeAssets>runtime</ExcludeAssets>`. It never references `Bakabase.Abstractions`, `Bakabase.Modules.ThirdParty`, `Bakabase.InsideWorld.*`, or `Bakabase.Service`.
2. **Not Shipped in Core Releases**: `src/scripts/check-release-contract.py` enforces that neither `Bakabase.Service` nor `Bakabase.App` references or ships `Bakabase.Plugins.External*` or `Bakabase.Plugins.ThirdParty*`.
3. **Ready for Separate Repository Extraction**: Moving `plugins/` into its own Git repository requires only replacing the single `<ProjectReference>` to `Bakabase.Plugin.Abstractions` with a NuGet `<PackageReference>`.

## Building `.bkp` Packages & Feed Index

```bash
python3 plugins/scripts/pack-bkp.py --out-dir /path/to/bkp-dist
```

Outputs 12 `<pluginId>-<version>.bkp` packages plus `index.json` and `index.min.json` with SHA-256 digests ready for local upload (`POST /plugins/packages`) or static HTTPS feed hosting.
