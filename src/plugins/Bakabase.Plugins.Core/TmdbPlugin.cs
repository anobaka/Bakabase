using System.Text.Json;
using Bakabase.Modules.ThirdParty.ThirdParties.Tmdb;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Plugins.Core;

/// <summary>
/// Built-in <see cref="IBakabasePlugin"/> implementation for TMDB (<c>core.tmdb</c>).
/// </summary>
public sealed class TmdbPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginEnhancerContributor
{
    private static readonly IReadOnlyList<PluginEnhancerTargetDescriptor> TmdbTargets =
    [
        new("title", "Title"),
        new("originalTitle", "Original Title"),
        new("overview", "Overview"),
        new("rating", "Rating"),
        new("voteCount", "Vote Count"),
        new("releaseDate", "Release Date"),
        new("runtime", "Runtime"),
        new("status", "Status"),
        new("tagline", "Tagline"),
        new("genres", "Genres", IsMultiple: true),
        new("productionCountries", "Production Countries", IsMultiple: true),
        new("spokenLanguages", "Spoken Languages", IsMultiple: true),
        new("cover", "Poster", IsMultiple: true),
        new("backdrop", "Backdrop", IsMultiple: true),
        new("budget", "Budget"),
        new("revenue", "Revenue")
    ];

    public static PluginManifest CreateManifest() => new()
    {
        Id = "core.tmdb",
        Name = "TMDB",
        LocalizedNames = new Dictionary<string, string>
        {
            ["zh-CN"] = "TMDB",
            ["en-US"] = "TMDB"
        },
        Description = "Fetches movie and series metadata, ratings, genres, posters, and backdrops from The Movie Database (TMDB).",
        LocalizedDescriptions = new Dictionary<string, string>
        {
            ["zh-CN"] = "从 TMDB 获取影视作品元数据、评分、类型、海报与背景图。"
        },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1006,
            EnhancerId = 7,
            ThirdPartyId = 11,
            LegacyOptionsJsonKey = "Tmdb"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        builder
            .AddAuthHttp(this)
            .AddEnhancer(this);
    }

    public bool SupportsProxy => true;

    public PluginFormSchema? ConfigurationSchema => new()
    {
        Title = "TMDB Configuration",
        Fields =
        [
            new PluginFormFieldSchema
            {
                Key = "apiKey",
                Label = "TMDB API Key / Read Access Token",
                Kind = PluginSchemaFieldKind.Secret
            },
            new PluginFormFieldSchema
            {
                Key = "language",
                Label = "Preferred Metadata Language",
                Kind = PluginSchemaFieldKind.Select,
                DefaultValueJson = "\"zh-CN\"",
                Options =
                [
                    new PluginSelectOption("zh-CN", "简体中文 (zh-CN)"),
                    new PluginSelectOption("en-US", "English (en-US)"),
                    new PluginSelectOption("ja-JP", "日本語 (ja-JP)")
                ]
            }
        ]
    };

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        Task.FromResult(new PluginCookieValidationResult(!string.IsNullOrWhiteSpace(cookie)));

    public IReadOnlyList<PluginEnhancerTargetDescriptor> Targets => TmdbTargets;

    public async Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(request.KeywordOrPath))
        {
            return new PluginEnhanceResult(null, []);
        }

        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetService<TmdbClient>();
        if (client == null)
        {
            return new PluginEnhanceResult(null, []);
        }

        var detail = await client.SearchAndGetFirst(request.KeywordOrPath);
        if (detail == null)
        {
            return new PluginEnhanceResult(null, []);
        }

        var fields = new List<PluginEnhancedFieldValue>();
        AddString(fields, "title", detail.Title);
        AddString(fields, "originalTitle", detail.OriginalTitle);
        AddString(fields, "overview", detail.Overview);
        if (detail.VoteAverage > 0)
        {
            AddJson(fields, "rating", detail.VoteAverage);
        }

        if (detail.VoteCount > 0)
        {
            AddJson(fields, "voteCount", detail.VoteCount);
        }

        AddString(fields, "releaseDate", detail.ReleaseDate?.ToString("yyyy-MM-dd"));
        if (detail.Runtime > 0)
        {
            AddJson(fields, "runtime", detail.Runtime);
        }

        AddString(fields, "status", detail.Status);
        AddString(fields, "tagline", detail.Tagline);

        var genres = detail.Genres?.Select(g => g.Name).Where(n => !string.IsNullOrWhiteSpace(n)).ToList();
        if (genres is { Count: > 0 })
        {
            AddJson(fields, "genres", genres);
        }

        if (!string.IsNullOrWhiteSpace(detail.PosterPath))
        {
            AddJson(fields, "cover", new[] { TmdbUrlBuilder.GetPosterUrl(detail.PosterPath) });
        }

        if (!string.IsNullOrWhiteSpace(detail.BackdropPath))
        {
            AddJson(fields, "backdrop", new[] { TmdbUrlBuilder.GetBackdropUrl(detail.BackdropPath) });
        }

        return new PluginEnhanceResult(detail.Id.ToString(), fields);
    }

    private static void AddString(List<PluginEnhancedFieldValue> list, string key, string? value)
    {
        if (!string.IsNullOrWhiteSpace(value))
        {
            AddJson(list, key, value);
        }
    }

    private static void AddJson<T>(List<PluginEnhancedFieldValue> list, string key, T value)
    {
        using var doc = JsonDocument.Parse(JsonSerializer.Serialize(value));
        list.Add(new PluginEnhancedFieldValue(key, doc.RootElement.Clone()));
    }
}
