using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.Steam;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Plugins.Core;

/// <summary>
/// Built-in <see cref="IBakabasePlugin"/> implementation for Steam (<c>core.steam</c>).
/// Ships permanently inside Bakabase while using the exact same single-track plugin contract as external plugins.
/// </summary>
public sealed class SteamPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginPlatformContributor,
    IPluginSubscriptionContributor
{
    private static readonly Regex StoreAppRegex =
        new(@"store\.steampowered\.com/app/(?<id>\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static PluginManifest CreateManifest() => new()
    {
        Id = "core.steam",
        Name = "Steam",
        LocalizedNames = new Dictionary<string, string>
        {
            ["zh-CN"] = "Steam",
            ["en-US"] = "Steam"
        },
        Description = "Synchronizes owned Steam games, detects local Steam library installations, and resolves Steam Store metadata.",
        LocalizedDescriptions = new Dictionary<string, string>
        {
            ["zh-CN"] = "同步已拥有的 Steam 游戏库、自动检测本地安装目录并解析 Steam 商店作品信息。"
        },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1009,
            ResourceSource = 2,
            ThirdPartyId = 12,
            LegacyOptionsJsonKey = "Steam",
            LegacyHoldingTable = "SteamApps"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddPlatform(this)
            .AddSubscription(this);
    }

    public bool SupportsProxy => true;

    public PluginFormSchema? ConfigurationSchema => new()
    {
        Title = "Steam Accounts",
        Fields =
        [
            new PluginFormFieldSchema
            {
                Key = "apiKey",
                Label = "Steam Web API Key",
                Kind = PluginSchemaFieldKind.Secret,
                Description = "Steam Web API key from steamcommunity.com/dev/apikey"
            },
            new PluginFormFieldSchema
            {
                Key = "steamId",
                Label = "Steam 64-bit ID",
                Kind = PluginSchemaFieldKind.Text,
                Description = "17-digit SteamID64 of the account"
            }
        ]
    };

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        Task.FromResult(new PluginCookieValidationResult(!string.IsNullOrWhiteSpace(cookie)));

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        if (!int.TryParse(sourceKey, out var appId) || appId <= 0)
        {
            return null;
        }

        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetService<SteamClient>();
        if (client == null)
        {
            return null;
        }

        var details = await client.GetAppDetails(appId, ct: ct);
        return details == null
            ? null
            : new PluginExternalIdentityDetail(
                sourceKey,
                details.Name ?? sourceKey,
                string.IsNullOrWhiteSpace(details.HeaderImage) ? null : [details.HeaderImage]);
    }

    public bool TryParseSharedUrl(Uri url, out string sourceKey)
    {
        var m = StoreAppRegex.Match(url.AbsoluteUri);
        if (m.Success)
        {
            sourceKey = m.Groups["id"].Value;
            return true;
        }

        sourceKey = string.Empty;
        return false;
    }

    public bool CanFetchFiles => true;

    public PluginHoldingTableSchema? HoldingTableSchema => new()
    {
        ExtraColumns =
        [
            new PluginHoldingColumnSchema("playtimeForever", "Playtime (min)", Sortable: true),
            new PluginHoldingColumnSchema("rtimeLastPlayed", "Last Played", Sortable: true)
        ],
        RowActions =
        [
            new PluginHoldingRowActionSchema("install", "Install via Steam"),
            new PluginHoldingRowActionSchema("launch", "Launch via Steam")
        ]
    };

    public async Task<IReadOnlyList<PluginPlatformHoldingItem>> EnumerateHoldingsAsync(CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var appService = scope.ServiceProvider.GetService<ISteamAppService>();
        if (appService == null)
        {
            return [];
        }

        await appService.SyncFromApi(ct: ct);
        var apps = await appService.GetAll();
        var items = new List<PluginPlatformHoldingItem>(apps.Count);

        foreach (var app in apps)
        {
            var lastPlayedUtc = app.RtimeLastPlayed > 0
                ? DateTimeOffset.FromUnixTimeSeconds(app.RtimeLastPlayed).UtcDateTime
                : (DateTime?)null;
            var cover = string.IsNullOrWhiteSpace(app.ImgIconUrl)
                ? $"https://cdn.cloudflare.steamstatic.com/steam/apps/{app.AppId}/header.jpg"
                : app.ImgIconUrl;

            using var attrDoc = JsonDocument.Parse(JsonSerializer.Serialize(new
            {
                playtimeForever = app.PlaytimeForever,
                rtimeLastPlayed = app.RtimeLastPlayed,
                hasCommunityVisibleStats = app.HasCommunityVisibleStats
            }));

            items.Add(new PluginPlatformHoldingItem(
                SourceKey: app.AppId.ToString(),
                Title: app.Name ?? app.AppId.ToString(),
                AccountKey: app.Account,
                LocalPath: app.IsInstalled ? app.InstallPath : null,
                CoverUrls: [cover],
                PurchasedAtUtc: lastPlayedUtc,
                Attributes: attrDoc.RootElement.Clone()));
        }

        return items;
    }

    public async Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct = default)
    {
        if (!int.TryParse(sourceKey, out var appId) || appId <= 0)
        {
            return null;
        }

        await using var scope = services.CreateAsyncScope();
        var appService = scope.ServiceProvider.GetService<ISteamAppService>();
        if (appService == null)
        {
            return null;
        }

        var app = await appService.GetByAppId(appId);
        return !string.IsNullOrWhiteSpace(app?.InstallPath) && Directory.Exists(app.InstallPath)
            ? app.InstallPath
            : null;
    }

    public async Task<PluginFetchHandoff> FetchHoldingAsync(
        string sourceKey,
        string workingDirectory,
        Func<int, string?, Task>? onProgress = null,
        CancellationToken ct = default)
    {
        if (!int.TryParse(sourceKey, out var appId) || appId <= 0)
        {
            return PluginFetchHandoff.Refuse($"'{sourceKey}' is not a valid Steam AppID.");
        }

        var existing = await DetectLocalPathAsync(sourceKey, ct);
        if (!string.IsNullOrWhiteSpace(existing))
        {
            return PluginFetchHandoff.FromLocalDirectory(existing);
        }

        return PluginFetchHandoff.Suspend(
            $"Waiting for Steam client installation of App #{appId}.",
            $"steam:{appId}");
    }

    public Task<JsonElement?> ExecuteHoldingActionAsync(
        string sourceKey,
        string actionId,
        JsonElement? payload,
        CancellationToken ct = default)
    {
        if (!int.TryParse(sourceKey, out var appId) || appId <= 0)
        {
            throw new ArgumentException($"Invalid Steam AppID '{sourceKey}'.");
        }

        var uri = actionId.ToLowerInvariant() switch
        {
            "install" => $"steam://install/{appId}",
            "launch" or "run" => $"steam://rungameid/{appId}",
            _ => throw new NotSupportedException($"Unsupported Steam holding action '{actionId}'.")
        };

        if (!OperatingSystem.IsLinux() || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DISPLAY")))
        {
            Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
        }

        using var doc = JsonDocument.Parse(JsonSerializer.Serialize(new { appId, action = actionId, protocolUri = uri }));
        return Task.FromResult<JsonElement?>(doc.RootElement.Clone());
    }

    public string Kind => "steam.ownedGames";
    public string Label => "Steam Owned Games";

    public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
        Task.FromResult<(bool, string?)>((true, null));

    public async Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default)
    {
        var holdings = await EnumerateHoldingsAsync(ct);
        return holdings.Select(h => new PluginSubscriptionItem(
            h.SourceKey,
            h.Title,
            $"https://store.steampowered.com/app/{h.SourceKey}",
            h.CoverUrls,
            h.PurchasedAtUtc)).ToList();
    }
}
