using System;
using System.Collections.Generic;
using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Abstractions.Models.View;

public record CacheOverviewViewModel
{
    public List<MediaLibraryCacheViewModel> MediaLibraryCaches { get; set; } = [];

    /// <summary>
    /// Cache stats for resources not associated with any media library
    /// </summary>
    public UnassociatedCacheViewModel? UnassociatedCaches { get; set; }

    /// <summary>
    /// Total distinct resources in this library.
    /// </summary>
    public int TotalResourceCount { get; set; }

    /// <summary>
    /// Deduplicated cached resource count per active <see cref="ResourceCacheType"/>.
    /// </summary>
    public Dictionary<int, int> TotalResourceCacheCountMap { get; set; } = [];

    public bool DisableCoverCache { get; set; }
    public bool DisablePlayableFileCache { get; set; }

    public AiCacheSummaryViewModel? AiCache { get; set; }
    public StorageSummaryViewModel? Storage { get; set; }

    public record MediaLibraryCacheViewModel
    {
        public int MediaLibraryId { get; set; }
        public string MediaLibraryName { get; set; } = null!;

        /// <summary>
        /// <see cref="ResourceCacheType"/> - Count
        /// </summary>
        public Dictionary<int, int> ResourceCacheCountMap { get; set; } = [];

        public int ResourceCount { get; set; }
    }

    public record UnassociatedCacheViewModel
    {
        /// <summary>
        /// <see cref="ResourceCacheType"/> - Count
        /// </summary>
        public Dictionary<int, int> ResourceCacheCountMap { get; set; } = [];

        public int ResourceCount { get; set; }
    }

    public record AiCacheSummaryViewModel
    {
        public bool Enabled { get; set; }
        public int TotalCount { get; set; }
        public int ExpiredCount { get; set; }
    }

    public record StorageSummaryViewModel
    {
        public long CoverBytes { get; set; }
        public long CoverFileCount { get; set; }
        public long TemporaryBytes { get; set; }
        public long TemporaryFileCount { get; set; }
        public long EnhancerBytes { get; set; }
        public long BrowserBytes { get; set; }
        public long FederationBytes { get; set; }
        public long TotalAppDataBytes { get; set; }
        public DateTimeOffset? ScannedAt { get; set; }
        public bool FromCache { get; set; }
        public bool Partial { get; set; }
    }
}

public record TemporaryCacheClearResultViewModel
{
    public int DeletedFileCount { get; set; }
    public long FreedBytes { get; set; }
}
