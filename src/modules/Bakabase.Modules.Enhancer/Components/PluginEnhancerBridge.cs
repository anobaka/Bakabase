using System.Globalization;
using System.Text.Json;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Exceptions;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Enhancer.Abstractions.Components;
using Bakabase.Modules.Enhancer.Abstractions.Models.Domain;
using Bakabase.Modules.Enhancer.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Enhancer.Models.Domain.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Modules.Enhancer.Components;

/// <summary>
/// Bridges dynamically loaded <see cref="IPluginEnhancerContributor"/> instances (.bkp and .js rules,
/// plus any plugin-owned Enhancer slots without a static C# <see cref="IEnhancer"/>) into Bakabase's
/// enhancer descriptor registry and execution pipeline.
/// </summary>
public static class PluginEnhancerBridge
{
    public static IReadOnlyList<IEnhancerDescriptor> BuildPluginDescriptors(
        IReadOnlySet<int> staticDescriptorIds,
        IPluginHostService? pluginHost,
        IProviderSlotRegistry? slotRegistry)
    {
        if (pluginHost == null || slotRegistry == null)
        {
            return [];
        }

        var list = new List<IEnhancerDescriptor>();
        foreach (var slot in slotRegistry.GetAllSlots(ProviderSlotKind.Enhancer))
        {
            if (staticDescriptorIds.Contains(slot.SlotId) || string.IsNullOrEmpty(slot.PluginId))
            {
                continue;
            }

            var loaded = pluginHost.TryGetLoadedPlugin(slot.PluginId);
            if (loaded is not { State: PluginLoadState.Loaded, Enhancer: not null } || !slot.IsActive)
            {
                continue;
            }

            var scopeSlot = slotRegistry.TryGetByPluginId(ProviderSlotKind.PropertyValueScope, slot.PluginId);
            var scopeId = scopeSlot?.SlotId ?? slot.SlotId;
            list.Add(CreateDescriptor(slot, scopeId, loaded));
        }

        return list;
    }

    public static IEnhancerDescriptor? TryGetPluginDescriptor(
        int enhancerId,
        IPluginHostService? pluginHost,
        IProviderSlotRegistry? slotRegistry)
    {
        if (pluginHost == null || slotRegistry == null)
        {
            return null;
        }

        var slot = slotRegistry.ResolveBySlotId(ProviderSlotKind.Enhancer, enhancerId);
        if (string.IsNullOrEmpty(slot.PluginId) || !slot.IsActive)
        {
            return null;
        }

        var loaded = pluginHost.TryGetLoadedPlugin(slot.PluginId);
        if (loaded is not { State: PluginLoadState.Loaded, Enhancer: not null })
        {
            return null;
        }

        var scopeSlot = slotRegistry.TryGetByPluginId(ProviderSlotKind.PropertyValueScope, slot.PluginId);
        return CreateDescriptor(slot, scopeSlot?.SlotId ?? slot.SlotId, loaded);
    }

    public static bool? TryGetRequiresLocalFiles(
        int enhancerId,
        IPluginHostService? pluginHost,
        IProviderSlotRegistry? slotRegistry)
    {
        if (pluginHost == null || slotRegistry == null)
        {
            return null;
        }

        var slot = slotRegistry.ResolveBySlotId(ProviderSlotKind.Enhancer, enhancerId);
        if (string.IsNullOrEmpty(slot.PluginId))
        {
            return null;
        }

        var loaded = pluginHost.TryGetLoadedPlugin(slot.PluginId);
        return loaded?.Enhancer?.RequiresLocalFiles;
    }

    public static IEnhancer? TryCreateEnhancer(
        int enhancerId,
        IServiceProvider services,
        IPluginHostService? pluginHost,
        IProviderSlotRegistry? slotRegistry,
        IFileManager? explicitFileManager = null)
    {
        if (pluginHost == null || slotRegistry == null)
        {
            return null;
        }

        var slot = slotRegistry.ResolveBySlotId(ProviderSlotKind.Enhancer, enhancerId);
        if (string.IsNullOrEmpty(slot.PluginId) || !slot.IsActive)
        {
            return null;
        }

        var loaded = pluginHost.TryGetLoadedPlugin(slot.PluginId);
        if (loaded is not { State: PluginLoadState.Loaded, Enhancer: not null })
        {
            return null;
        }

        var scopeSlot = slotRegistry.TryGetByPluginId(ProviderSlotKind.PropertyValueScope, slot.PluginId);
        var descriptor = CreateDescriptor(slot, scopeSlot?.SlotId ?? slot.SlotId, loaded);
        var fileManager = explicitFileManager ?? services.GetService<IFileManager>();
        var httpFactory = services.GetService<IHttpClientFactory>();
        return new PluginEnhancerAdapter(slot.SlotId, slot.PluginId, loaded.Enhancer, descriptor, fileManager, httpFactory);
    }

    private static PluginEnhancerDescriptorAdapter CreateDescriptor(
        ProviderSlotEntry slot,
        int scopeSlotId,
        LoadedPluginInstance loaded)
    {
        var targets = loaded.Enhancer!.Targets
            .Select((t, idx) => new PluginEnhancerTargetDescriptorAdapter(idx + 1, t))
            .ToArray();
        return new PluginEnhancerDescriptorAdapter(
            slot.SlotId,
            slot.EffectiveDisplayName,
            string.IsNullOrWhiteSpace(loaded.Manifest.Description) ? null : loaded.Manifest.Description,
            scopeSlotId,
            targets);
    }
}

internal sealed class PluginEnhancerTargetDescriptorAdapter : IEnhancerTargetDescriptor
{
    public PluginEnhancerTargetDescriptorAdapter(int id, PluginEnhancerTargetDescriptor source)
    {
        Id = id;
        Key = source.Key;
        Name = source.Label;
        Description = source.Description;
        EnumId = (EnhancerId)1;
        IsDynamic = false;

        var normalizedKey = source.Key.Trim().ToLowerInvariant();
        if (normalizedKey is "cover" or "covers" or "poster")
        {
            PropertyType = PropertyType.Attachment;
            ValueType = StandardValueType.ListString;
            ReservedPropertyCandidate = ReservedProperty.Cover;
        }
        else if (normalizedKey is "rating" or "score")
        {
            PropertyType = PropertyType.Rating;
            ValueType = StandardValueType.Decimal;
            ReservedPropertyCandidate = ReservedProperty.Rating;
        }
        else if (normalizedKey is "introduction" or "description" or "summary" or "overview")
        {
            PropertyType = PropertyType.MultilineText;
            ValueType = StandardValueType.String;
            ReservedPropertyCandidate = ReservedProperty.Introduction;
        }
        else if (source.IsMultiple)
        {
            PropertyType = PropertyType.MultipleChoice;
            ValueType = StandardValueType.ListString;
        }
        else
        {
            PropertyType = PropertyType.SingleLineText;
            ValueType = StandardValueType.String;
        }
    }

    public int Id { get; }
    public string Key { get; }
    public string Name { get; }
    public Enum EnumId { get; }
    public StandardValueType ValueType { get; }
    public PropertyType PropertyType { get; }
    public bool IsDynamic { get; }
    public string? Description { get; }
    public int[]? OptionsItems => null;
    public IEnhancementConverter? EnhancementConverter => null;
    public ReservedProperty? ReservedPropertyCandidate { get; }
}

internal sealed class PluginEnhancerDescriptorAdapter(
    int id,
    string name,
    string? description,
    int propertyValueScope,
    PluginEnhancerTargetDescriptorAdapter[] targets) : IEnhancerDescriptor
{
    private readonly Dictionary<int, PluginEnhancerTargetDescriptorAdapter> _byId =
        targets.ToDictionary(t => t.Id);

    private readonly Dictionary<string, PluginEnhancerTargetDescriptorAdapter> _byKey =
        targets.ToDictionary(t => t.Key, StringComparer.OrdinalIgnoreCase);

    public int Id { get; } = id;
    public string Name { get; } = name;
    public string? Description { get; } = description;
    public IEnhancerTargetDescriptor[] Targets { get; } = targets.Cast<IEnhancerTargetDescriptor>().ToArray();
    public int PropertyValueScope { get; } = propertyValueScope;
    public EnhancerTag[] Tags => [];

    public PluginEnhancerTargetDescriptorAdapter? TryGetByKey(string key) =>
        _byKey.GetValueOrDefault(key);

    public IEnhancerTargetDescriptor this[int target] =>
        _byId.TryGetValue(target, out var td)
            ? td
            : throw new DevException($"Plugin enhancer target #{target} of enhancer #{Id} ({Name}) was not found.");
}

internal sealed class PluginEnhancerAdapter(
    int enhancerId,
    string pluginId,
    IPluginEnhancerContributor contributor,
    PluginEnhancerDescriptorAdapter descriptor,
    IFileManager? fileManager,
    IHttpClientFactory? httpClientFactory) : IEnhancer
{
    public int Id => enhancerId;

    public async Task<EnhancementResult?> CreateEnhancements(
        Resource resource,
        EnhancerFullOptions options,
        EnhancementLogCollector logCollector,
        CancellationToken ct)
    {
        var keyword = ExtractKeyword(resource);
        if (string.IsNullOrWhiteSpace(keyword))
        {
            return new EnhancementResult { Values = [], Logs = logCollector.GetLogs() };
        }

        try
        {
            var result = await contributor.EnhanceAsync(
                new PluginEnhanceRequest(keyword, ExternalId: null, Options: null),
                ct);

            if (result.Logs != null)
            {
                foreach (var log in result.Logs)
                {
                    logCollector.LogInfo("PluginLog", log);
                }
            }

            var rawValues = new List<EnhancementRawValue>();
            foreach (var field in result.Values)
            {
                var target = descriptor.TryGetByKey(field.TargetKey);
                if (target == null)
                {
                    continue;
                }

                var converted = await ConvertJsonFieldAsync(resource, target, field.Value, ct);
                if (converted != null)
                {
                    rawValues.Add(new EnhancementRawValue
                    {
                        Target = target.Id,
                        Value = converted,
                        ValueType = target.ValueType
                    });
                }
            }

            return new EnhancementResult
            {
                Values = rawValues,
                Logs = logCollector.GetLogs()
            };
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logCollector.LogError(EnhancementLogEvent.Error, ex.Message);
            return new EnhancementResult
            {
                Values = [],
                Logs = logCollector.GetLogs(),
                ErrorMessage = ex.Message
            };
        }
    }

    private static string ExtractKeyword(Resource resource)
    {
        if (!string.IsNullOrWhiteSpace(resource.FileName))
        {
            return resource.IsFile
                ? Path.GetFileNameWithoutExtension(resource.FileName)
                : resource.FileName;
        }

        if (!string.IsNullOrWhiteSpace(resource.Path))
        {
            var trimmed = resource.Path.TrimEnd('/', '\\');
            return resource.IsFile
                ? Path.GetFileNameWithoutExtension(trimmed)
                : Path.GetFileName(trimmed);
        }

        return resource.DisplayName ?? string.Empty;
    }

    private async Task<object?> ConvertJsonFieldAsync(
        Resource resource,
        PluginEnhancerTargetDescriptorAdapter target,
        JsonElement element,
        CancellationToken ct)
    {
        if (element.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
        {
            return null;
        }

        if (target.PropertyType == PropertyType.Attachment)
        {
            var items = ReadStringList(element);
            if (items.Count == 0)
            {
                return null;
            }

            var paths = new List<string>();
            for (var i = 0; i < items.Count; i++)
            {
                var item = items[i];
                if (Uri.TryCreate(item, UriKind.Absolute, out var uri) &&
                    (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
                {
                    if (fileManager == null || httpClientFactory == null)
                    {
                        continue;
                    }

                    using var client = httpClientFactory.CreateClient(InternalOptions.HttpClientNames.Default);
                    var bytes = await client.GetByteArrayAsync(uri, ct);
                    var ext = Path.GetExtension(uri.AbsolutePath);
                    if (string.IsNullOrWhiteSpace(ext) || ext.Length > 6)
                    {
                        ext = ".jpg";
                    }

                    var targetPath = fileManager.GetEnhancerResourceFilePath(
                        pluginId, resource.Id.ToString(CultureInfo.InvariantCulture), $"cover-{i}{ext}");
                    paths.Add(await fileManager.Save(targetPath, bytes, ct));
                }
                else if (!string.IsNullOrWhiteSpace(item))
                {
                    paths.Add(item);
                }
            }

            return paths.Count > 0 ? paths : null;
        }

        return target.ValueType switch
        {
            StandardValueType.Decimal => TryReadDecimal(element, out var dec) ? dec : null,
            StandardValueType.ListString => ReadStringList(element) is { Count: > 0 } list ? list : null,
            _ => ReadScalarString(element) is { Length: > 0 } str ? str : null
        };
    }

    private static string? ReadScalarString(JsonElement element) => element.ValueKind switch
    {
        JsonValueKind.String => element.GetString()?.Trim(),
        JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False => element.GetRawText(),
        JsonValueKind.Array => string.Join(", ", ReadStringList(element)),
        _ => null
    };

    private static List<string> ReadStringList(JsonElement element)
    {
        if (element.ValueKind == JsonValueKind.String)
        {
            var s = element.GetString()?.Trim();
            return string.IsNullOrEmpty(s) ? [] : [s];
        }

        if (element.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var list = new List<string>();
        foreach (var child in element.EnumerateArray())
        {
            var s = ReadScalarString(child);
            if (!string.IsNullOrWhiteSpace(s))
            {
                list.Add(s);
            }
        }

        return list;
    }

    private static bool TryReadDecimal(JsonElement element, out decimal value)
    {
        if (element.ValueKind == JsonValueKind.Number && element.TryGetDecimal(out value))
        {
            return true;
        }

        if (element.ValueKind == JsonValueKind.String &&
            decimal.TryParse(element.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out value))
        {
            return true;
        }

        value = 0;
        return false;
    }
}
