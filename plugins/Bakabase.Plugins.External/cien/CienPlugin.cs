using System.Text.Json;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class CienPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "Ci-en";
    protected override string LoginUrl => "https://ci-en.dlsite.com/";
    protected override string ValidationProbeUrl => "https://ci-en.dlsite.com/mypage";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.cien", "Ci-en", "Ci-en", 9, "Cien", typeof(CienPlugin));
}
