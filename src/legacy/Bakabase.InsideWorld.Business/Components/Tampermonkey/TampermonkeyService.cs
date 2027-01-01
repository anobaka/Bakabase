using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Bakabase.Infrastructures.Components.App;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bootstrap.Components.Configuration.Abstractions;
using AppContext = Bakabase.Infrastructures.Components.App.AppContext;

namespace Bakabase.InsideWorld.Business.Components.Tampermonkey;

public class TampermonkeyService
{
    private const string InstallScriptUrlTemplate = "https://www.tampermonkey.net/script_installation.php#url={jsUrl}";
    public const string BundledScriptRelativePath = "scripts/bakabase.user.js";
    public const string ScriptFileEnvironmentVariable = "BAKABASE_TAMPERMONKEY_SCRIPT_FILE";

    private readonly AppContext _appContext;
    private readonly IBOptionsManager<AppOptions> _appOptions;
    private readonly string _bundledScriptFile;
    private readonly IPluginHostService? _pluginHost;

    public TampermonkeyService(
        AppContext appContext,
        IBOptionsManager<AppOptions> appOptions,
        IPluginHostService? pluginHost = null)
        : this(appContext, appOptions, Path.Combine(System.AppContext.BaseDirectory, "scripts", "bakabase.user.js"), pluginHost)
    {
    }

    internal TampermonkeyService(
        AppContext appContext,
        IBOptionsManager<AppOptions> appOptions,
        string bundledScriptFile,
        IPluginHostService? pluginHost = null)
    {
        _appContext = appContext;
        _appOptions = appOptions;
        _bundledScriptFile = bundledScriptFile;
        _pluginHost = pluginHost;
    }

    /// <summary>
    /// Opens the Tampermonkey install dialog pointing to the local API endpoint,
    /// which serves the script with the current API endpoint pre-filled.
    /// </summary>
    public Task Install()
    {
        var jsUrl = $"{_appContext.ApiEndpoint}/tampermonkey/script/bakabase.user.js";
        var installUrl = InstallScriptUrlTemplate.Replace("{jsUrl}", jsUrl);
        Process.Start(new ProcessStartInfo(installUrl) { UseShellExecute = true });
        return Task.CompletedTask;
    }

    /// <summary>
    /// Reads an explicitly configured local script asset, or the bundled local script
    /// packaged alongside the server, and seeds its stored API URL before it runs.
    /// The installed script updates from the same Bakabase origin. The explicit
    /// origin survives background requests through an HTTPS reverse proxy, while
    /// the API endpoint and language are seeded only when their stored choices are empty.
    /// </summary>
    public Task<string?> GetScript(string apiEndpoint) =>
        GetScript(apiEndpoint, Environment.GetEnvironmentVariable(ScriptFileEnvironmentVariable));

    // Taking the selected source explicitly keeps tests independent of process-wide
    // environment changes while exercising the same installation pipeline.
    internal async Task<string?> GetScript(string apiEndpoint, string? scriptFile)
    {
        if (!TryNormalizeOrigin(apiEndpoint, out var origin))
        {
            throw new ArgumentException("An HTTP(S) origin is required.", nameof(apiEndpoint));
        }

        // Deployment administrators may mount a test build as a read-only asset.
        // A failed explicit override must not silently fall back to the bundled build.
        var targetFile = !string.IsNullOrEmpty(scriptFile) ? scriptFile : _bundledScriptFile;
        string template;
        try
        {
            template = await File.ReadAllTextAsync(targetFile);
        }
        catch
        {
            return null;
        }

        // Production bundlers erase an empty default constant. Insert outside the
        // compiled bundle instead, after the metadata so extension installation and
        // local updates keep working. Never overwrite a user's existing preferences.
        const string metadataEnd = "// ==/UserScript==";
        if (!template.StartsWith("// ==UserScript==", StringComparison.Ordinal)) return null;
        var end = template.IndexOf(metadataEnd, StringComparison.Ordinal);
        if (end < 0) return null;
        var updateUrl = $"{origin}/Tampermonkey/script/bakabase.user.js?apiEndpoint={Uri.EscapeDataString(origin!)}";
        var metadata = template[..end];
        foreach (var field in new[] {"updateURL", "downloadURL"})
        {
            var pattern = @"(?m)^(//[ \t]*@" + field + @"[ \t]+)[^\r\n]*";
            metadata = Regex.IsMatch(metadata, pattern)
                ? Regex.Replace(metadata, pattern, match => match.Groups[1].Value + updateUrl)
                : metadata + $"// @{field} {updateUrl}\n";
        }
        template = metadata + template[end..];
        end = metadata.Length;
        // A wildcard @connect still asks for permission when a new host is first used.
        // Declare the installed server explicitly as the intended LAN destination.
        var endpoint = new Uri(origin!);
        var connectHost = endpoint.HostNameType == UriHostNameType.IPv6 ? endpoint.Host : endpoint.IdnHost;
        var connectLine = $"// @connect      {connectHost}\n";
        if (!Regex.IsMatch(template[..end], @"(?m)^//\s*@connect\s+" + Regex.Escape(connectHost) + @"\s*$"))
        {
            template = template.Insert(end, connectLine);
            end += connectLine.Length;
        }

        var extraModules = new StringBuilder();
        var hasSiteMatch = false;
        if (_pluginHost != null)
        {
            foreach (var status in _pluginHost.GetPluginStatuses())
            {
                if (status.State != PluginLoadState.Loaded || !status.Enabled) continue;
                var loaded = _pluginHost.TryGetLoadedPlugin(status.Id);
                if (loaded?.Userscript == null) continue;

                var contribution = await loaded.Userscript.GetUserscriptContributionAsync();
                // A legacy metadata-only package must not activate a site in
                // a host that no longer contains its implementation.
                if (contribution == null || string.IsNullOrWhiteSpace(contribution.ModuleJavaScript)) continue;

                foreach (var matchPattern in contribution.MatchPatterns)
                {
                    var trimmedPattern = matchPattern?.Trim();
                    if (string.IsNullOrEmpty(trimmedPattern) || Regex.IsMatch(trimmedPattern, @"\s")) continue;
                    hasSiteMatch = true;
                    if (!Regex.IsMatch(template[..end], @"(?m)^//\s*@match\s+" + Regex.Escape(trimmedPattern) + @"\s*$"))
                    {
                        var line = $"// @match        {trimmedPattern}\n";
                        template = template.Insert(end, line);
                        end += line.Length;
                    }
                }

                foreach (var host in contribution.ConnectHosts)
                {
                    var trimmedHost = host?.Trim();
                    if (string.IsNullOrEmpty(trimmedHost) || Regex.IsMatch(trimmedHost, @"\s")) continue;
                    if (!Regex.IsMatch(template[..end], @"(?m)^//\s*@connect\s+" + Regex.Escape(trimmedHost) + @"\s*$"))
                    {
                        var line = $"// @connect      {trimmedHost}\n";
                        template = template.Insert(end, line);
                        end += line.Length;
                    }
                }

                extraModules.AppendLine()
                    .AppendLine($"// === Bakabase Plugin Userscript Module: {status.Id} ===")
                    .AppendLine("(() => {")
                    .AppendLine("  try {")
                    .AppendLine(contribution.ModuleJavaScript)
                    .AppendLine($"  }} catch (err) {{ console.error('[BakabasePlugin:{status.Id}]', err); }}")
                    .AppendLine("})();");
            }
        }

        if (hasSiteMatch)
        {
            // Do not drop all @match lines when there are no site packages:
            // some managers would otherwise execute the host on every page.
            var header = Regex.Replace(template[..end],
                @"(?m)^//[ 	]*@match[ 	]+https://bakabase\.invalid/\*[ 	]*?
", string.Empty);
            template = header + template[end..];
            end = header.Length;
        }

        var locale = AppService.NormalizeLanguageCode(_appOptions.Value.Language) == "zh-CN" ? "zh" : "en";
        var bootstrap = $$"""

            // Bakabase connection bootstrap
            (() => {
              if (!GM_getValue('api_base_url', '')) {
                GM_setValue('api_base_url', {{JsonSerializer.Serialize(origin)}});
              }
              if (!GM_getValue('locale', '')) {
                GM_setValue('locale', {{JsonSerializer.Serialize(locale)}});
              }
            })();

            """;
        var finalScript = template.Insert(end + metadataEnd.Length, bootstrap);
        return extraModules.Length > 0 ? finalScript + extraModules : finalScript;
    }

    public static bool TryNormalizeOrigin(string? value, out string? origin)
    {
        origin = null;
        if (string.IsNullOrEmpty(value) || value.Length > 2048 ||
            !Regex.IsMatch(value, @"\Ahttps?://[^/?#\\\s]+/?\z", RegexOptions.IgnoreCase) ||
            !Uri.TryCreate(value, UriKind.Absolute, out var uri) || !uri.IsWellFormedOriginalString() ||
            !string.IsNullOrEmpty(uri.UserInfo) || uri.Port <= 0 ||
            uri.HostNameType == UriHostNameType.Unknown || uri.Host is "0.0.0.0" or "[::]")
        {
            return false;
        }

        origin = uri.GetLeftPart(UriPartial.Authority);
        return true;
    }
}
