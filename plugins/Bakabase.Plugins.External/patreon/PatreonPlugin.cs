using System.Text.Json;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class PatreonPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "Patreon";
    protected override string LoginUrl => "https://www.patreon.com/login";
    protected override string ValidationProbeUrl => "https://www.patreon.com/api/current_user";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.patreon", "Patreon", "Patreon", 10, "Patreon", typeof(PatreonPlugin));
}
