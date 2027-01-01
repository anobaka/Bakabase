using System.Text.Json;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class FantiaPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "Fantia";
    protected override string LoginUrl => "https://fantia.jp/sessions/signin";
    protected override string ValidationProbeUrl => "https://fantia.jp/api/v1/me";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.fantia", "Fantia", "Fantia", 8, "Fantia", typeof(FantiaPlugin));
}
