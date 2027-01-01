using System.Text.Json;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class FanboxPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "PIXIV FANBOX";
    protected override string LoginUrl => "https://www.fanbox.cc/";
    protected override string ValidationProbeUrl => "https://api.fanbox.cc/plan.listCreator?userId=official";
    protected override string? ProbeOrigin => "https://www.fanbox.cc";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.fanbox", "PIXIV FANBOX", "PIXIV FANBOX", 7, "Fanbox", typeof(FanboxPlugin));
}
