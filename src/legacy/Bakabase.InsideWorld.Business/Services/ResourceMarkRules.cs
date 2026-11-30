using System;
using System.Collections.Generic;
using System.Linq;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Newtonsoft.Json;

namespace Bakabase.InsideWorld.Business.Services;

internal static class ResourceMarkRules
{
    internal static ResourceMarkConfig Resolve(int markId, string configJson, IReadOnlyDictionary<int, ExtensionGroup> groups)
    {
        var config = JsonConvert.DeserializeObject<ResourceMarkConfig>(configJson)
                     ?? throw new InvalidOperationException($"Resource mark {markId} has no matching configuration.");
        if (config.MatchMode is not (PathMatchMode.Layer or PathMatchMode.Regex) ||
            config.MatchMode == PathMatchMode.Layer && !config.Layer.HasValue ||
            config.MatchMode == PathMatchMode.Regex && string.IsNullOrWhiteSpace(config.Regex) ||
            config.ApplyScope is not (PathMarkApplyScope.MatchedOnly or PathMarkApplyScope.MatchedAndSubdirectories) ||
            config.FsTypeFilter is not (null or PathFilterFsType.File or PathFilterFsType.Directory))
            throw new InvalidOperationException($"Resource mark {markId} has an invalid matching configuration.");
        if (config.ExtensionGroupIds is {Count: > 0})
        {
            var extensions = new List<string>(config.Extensions ?? []);
            foreach (var groupId in config.ExtensionGroupIds)
            {
                if (!groups.TryGetValue(groupId, out var group))
                    throw new InvalidOperationException($"Resource mark {markId} refers to missing extension group {groupId}.");
                extensions.AddRange(group.Extensions ?? []);
            }
            config.Extensions = extensions.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        }
        return config;
    }
}
