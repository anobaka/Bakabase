using System;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Infrastructures.Components.Orm;
using Bakabase.InsideWorld.Business.Components.CollectionMemo.Models.Db;
using Bakabase.InsideWorld.Business.Components.Downloader.Models.Db;
using Bakabase.InsideWorld.Business.Components.PlayList.Models.Db;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Db;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.Modules.BulkModification.Components;
using Bakabase.Modules.BulkModification.Models.Db;
using Bakabase.Modules.Comparison.Components;
using Bakabase.Modules.HealthScore.Components;
using Bakabase.Modules.HealthScore.Models.Db;
using Bakabase.Modules.Preference.Abstractions;
using Bakabase.Modules.Preference.Models.Db;
using Bakabase.Modules.AI.Models.Db;
using Bakabase.Modules.Comparison.Models.Db;
using Bakabase.Modules.DataCard.Abstractions.Models.Db;
using Bakabase.Modules.DataSync.Models.Db;
using Bakabase.Modules.Downloader.Models.Db;
using Bakabase.Modules.Notification.Abstractions.Models.Db;
using Bakabase.Modules.PluginHost.Models.Db;
using Bakabase.Modules.Property.Abstractions.Models.Db;
using Bakabase.Modules.Subscription.Abstractions.Models.Db;
using Bakabase.Modules.Workflow.Abstractions.Models.Db;
using Bakabase.Modules.Workflow.Artifacts;
using Microsoft.EntityFrameworkCore;
using EnhancementRecord = Bakabase.Abstractions.Models.Db.EnhancementRecord;
using ReservedPropertyValue = Bakabase.Abstractions.Models.Db.ReservedPropertyValue;

namespace Bakabase.InsideWorld.Business
{
    public class BakabaseDbContext : DbContext, IBulkModificationDbContext, IComparisonDbContext, IHealthScoreDbContext, IPreferenceDbContext
    {
        /// <summary>
        /// Dormant: only <c>TextSystemMigrator</c> still reads it, to copy the rows into
        /// <see cref="TextTypes"/> / <see cref="TextEntries"/>. See <see cref="LegacySpecialText"/>.
        /// </summary>
        public DbSet<LegacySpecialText> SpecialTexts { get; set; }
        public DbSet<PlayListDbModel> Playlists { get; set; }
        public DbSet<CollectionMemoTargetDbModel> CollectionMemoTargets { get; set; }
        public DbSet<CollectionMemoRangeDbModel> CollectionMemoRanges { get; set; }
        public DbSet<CollectionMemoSettingsDbModel> CollectionMemoSettings { get; set; }

        public DbSet<DownloadTaskDbModel> DownloadTasks { get; set; }
        public DbSet<Bakabase.Modules.Downloader.Cloud.CloudOperationDbModel> CloudDownloadOperations { get; set; }
        public DbSet<Bakabase.Modules.Downloader.Cloud.CloudDownloadOwnedCopyDbModel> CloudDownloadOwnedCopies { get; set; }
        public DbSet<ManagedDownloadTaskDbModel> ManagedDownloadTasks { get; set; }
        public DbSet<DownloadTaskFileDbModel> DownloadTaskFiles { get; set; }

        public DbSet<DownloadRecordDbModel> DownloadRecords { get; set; }
        public DbSet<DownloadResultDbModel> DownloadResults { get; set; }
        public DbSet<DownloadResultOwnerDbModel> DownloadResultOwners { get; set; }
        public DbSet<DownloadResultProcessingDbModel> DownloadResultProcessing { get; set; }
        public DbSet<ArtifactOperationDbModel> ArtifactOperations { get; set; }
        public DbSet<ArtifactDbModel> Artifacts { get; set; }
        public DbSet<ArtifactConsumerDbModel> ArtifactConsumers { get; set; }
        public DbSet<ArtifactLineageDbModel> ArtifactLineage { get; set; }
        public DbSet<ArtifactOperationBindingDbModel> ArtifactOperationBindings { get; set; }

        public DbSet<PasswordDbModel> Passwords { get; set; }

        public DbSet<BulkModificationDbModel> BulkModifications { get; set; }
        public DbSet<BulkModificationDiffDbModel> BulkModificationDiffs { get; set; }

        // HealthScore module tables
        public DbSet<HealthScoreProfileDbModel> HealthScoreProfiles { get; set; }
        public DbSet<ResourceHealthScoreDbModel> ResourceHealthScores { get; set; }

        // Preference module tables
        public DbSet<PreferenceProfileDbModel> PreferenceProfiles { get; set; }
        public DbSet<ResourcePreferenceScoreDbModel> ResourcePreferenceScores { get; set; }
        public DbSet<ResourcePreferenceFeatureCacheDbModel> ResourcePreferenceFeatureCaches { get; set; }
        public DbSet<PreferenceFeedbackDbModel> PreferenceFeedbacks { get; set; }

        public DbSet<CustomPropertyDbModel> CustomProperties { get; set; }
        public DbSet<CustomPropertyValueDbModel> CustomPropertyValues { get; set; }

        public DbSet<EnhancementDbModel> Enhancements { get; set; }
        public DbSet<EnhancementRecord> EnhancementRecords { get; set; }

        public DbSet<ResourceDbModel> ResourcesV2 { get; set; }
        public DbSet<ReservedPropertyValue> ReservedPropertyValues { get; set; }
        public DbSet<Modules.Alias.Abstractions.Models.Db.Alias> AliasesV2 { get; set; }
        public DbSet<ResourceCacheDbModel> ResourceCaches { get; set; }

        public DbSet<PlayHistoryDbModel> PlayHistories { get; set; }
        public DbSet<ResourceConsumptionProgressDbModel> ResourceConsumptionProgresses { get; set; }
        public DbSet<PropertyValueScopePreferenceDbModel> PropertyValueScopePreferences { get; set; }
        public DbSet<ThirdPartyContentTrackerDbModel> ThirdPartyContentTrackers { get; set; }

        public DbSet<ExtensionGroupDbModel> ExtensionGroups { get; set; }
        public DbSet<MediaLibraryTemplateDbModel> MediaLibraryTemplates { get; set; }
        public DbSet<MediaLibraryV2DbModel> MediaLibrariesV2 { get; set; }

        public DbSet<PostParserTaskDbModel> PostParserTasks { get; set; }

        // New tables for media library refactoring
        public DbSet<PathMarkDbModel> PathMarks { get; set; }
        public DbSet<MediaLibraryResourceMappingDbModel> MediaLibraryResourceMappings { get; set; }
        public DbSet<ResourceProfileDbModel> ResourceProfiles { get; set; }
        public DbSet<ResourceScopeDbModel> ResourceScopes { get; set; }
        public DbSet<ResourceProcessingJobDbModel> ResourceProcessingJobs { get; set; }

        // PathMark effect tracking tables
        public DbSet<ResourceMarkEffectDbModel> ResourceMarkEffects { get; set; }
        public DbSet<PropertyMarkEffectDbModel> PropertyMarkEffects { get; set; }

        public DbSet<ResourceMoveRecordDbModel> ResourceMoveRecords { get; set; }

        // AI module tables (provider unified across LLM and AIGC capabilities)
        public DbSet<AiProviderDbModel> AiProviders { get; set; }
        public DbSet<LlmUsageLogDbModel> LlmUsageLogs { get; set; }
        public DbSet<LlmCallCacheEntryDbModel> LlmCallCacheEntries { get; set; }
        public DbSet<AiFeatureConfigDbModel> AiFeatureConfigs { get; set; }
        public DbSet<ChatConversationDbModel> ChatConversations { get; set; }
        public DbSet<ChatMessageDbModel> ChatMessages { get; set; }
        public DbSet<LlmToolConfigDbModel> LlmToolConfigs { get; set; }

        // AIGC tables
        public DbSet<AigcGeneratorDbModel> AigcGenerators { get; set; }
        public DbSet<AigcGeneratorPropertyPresetDbModel> AigcGeneratorPropertyPresets { get; set; }
        public DbSet<AigcGenerationRunDbModel> AigcGenerationRuns { get; set; }
        public DbSet<AigcArtifactDbModel> AigcArtifacts { get; set; }

        // Resource source tables
        public DbSet<ResourceSourceLinkDbModel> ResourceSourceLinks { get; set; }
        public DbSet<ResourceExternalIdentityDbModel> ResourceExternalIdentities { get; set; }
        public DbSet<SourceMetadataMappingDbModel> SourceMetadataMappings { get; set; }
        public DbSet<SteamAppDbModel> SteamApps { get; set; }
        public DbSet<DLsiteWorkDbModel> DLsiteWorks { get; set; }
        public DbSet<ExHentaiGalleryDbModel> ExHentaiGalleries { get; set; }

        // DataCard module tables
        public DbSet<DataCardTypeDbModel> DataCardTypes { get; set; }
        public DbSet<DataCardDbModel> DataCards { get; set; }
        public DbSet<DataCardPropertyValueDbModel> DataCardPropertyValues { get; set; }

        // Notification module table
        public DbSet<NotificationDbModel> Notifications { get; set; }

        // Subscription module tables
        public DbSet<SubscriptionDbModel> Subscriptions { get; set; }
        public DbSet<SubscriptionSnapshotDbModel> SubscriptionSnapshots { get; set; }

        // Workflow module tables
        public DbSet<WorkflowDefinitionDbModel> WorkflowDefinitions { get; set; }
        public DbSet<WorkflowActivityDbModel> WorkflowActivities { get; set; }
        public DbSet<WorkflowRunDbModel> WorkflowRuns { get; set; }
        public DbSet<WorkflowNodeExecutionDbModel> WorkflowNodeExecutions { get; set; }

        // Comparison module tables
        public DbSet<ComparisonPlanDbModel> ComparisonPlans { get; set; }
        public DbSet<ComparisonRuleDbModel> ComparisonRules { get; set; }
        public DbSet<ComparisonResultGroupDbModel> ComparisonResultGroups { get; set; }
        public DbSet<ComparisonResultGroupMemberDbModel> ComparisonResultGroupMembers { get; set; }
        public DbSet<ComparisonResultPairDbModel> ComparisonResultPairs { get; set; }

        // Text module tables
        public DbSet<Modules.Text.Abstractions.Models.Db.TextType> TextTypes { get; set; }
        public DbSet<Modules.Text.Abstractions.Models.Db.TextEntry> TextEntries { get; set; }
        public DbSet<FileRenameEntry> FileRenameEntries { get; set; }

        // Acquisition module tables
        public DbSet<Modules.Acquisition.Abstractions.Models.Db.AcquisitionLeadDbModel> AcquisitionLeads { get; set; }
        public DbSet<Modules.Acquisition.Abstractions.Models.Db.AcquisitionTaskDbModel> AcquisitionTasks { get; set; }
        public DbSet<Modules.Acquisition.Abstractions.Models.Db.ProcessingPlanRevisionDbModel> ProcessingPlanRevisions { get; set; }
        public DbSet<Modules.Acquisition.Abstractions.Models.Db.AcquisitionHandoffDbModel> AcquisitionHandoffs { get; set; }

        // Collection module tables
        public DbSet<Modules.Collection.Abstractions.Models.Db.CollectionDbModel> Collections { get; set; }

        public DbSet<Modules.Collection.Abstractions.Models.Db.CollectionResourceMappingDbModel>
            CollectionResourceMappings { get; set; }

        public DbSet<ResourceMatchSuggestionDbModel> ResourceMatchSuggestions { get; set; }

        // Data sync state (spec §4). Never synced itself: see DataSyncDbSetClassification.
        public DbSet<DataSyncEntityDbModel> DataSyncEntities { get; set; }
        public DbSet<DataSyncKeyAliasDbModel> DataSyncKeyAliases { get; set; }
        public DbSet<DataSyncApplyLogDbModel> DataSyncApplyLogs { get; set; }
        public DbSet<DataSyncLinkDbModel> DataSyncLinks { get; set; }
        public DbSet<DataSyncPeerBaseDbModel> DataSyncPeerBases { get; set; }
        public DbSet<DataSyncInboxItemDbModel> DataSyncInboxItems { get; set; }
        public DbSet<DataSyncLocalStateDbModel> DataSyncLocalStates { get; set; }
        public DbSet<DataSyncReaderDbModel> DataSyncReaders { get; set; }
        public DbSet<MetadataSourceClockDbModel> MetadataSourceClocks { get; set; }
        public DbSet<MetadataSourceChangeDbModel> MetadataSourceChanges { get; set; }
        public DbSet<MetadataSummaryChangeDbModel> MetadataSummaryChanges { get; set; }

        // PluginHost slot registry and unified platform holdings tables
        public DbSet<ProviderSlotDbModel> ProviderSlots { get; set; }
        public DbSet<PlatformHoldingDbModel> PlatformHoldings { get; set; }

        public BakabaseDbContext()
        {
        }

        public BakabaseDbContext(DbContextOptions<BakabaseDbContext> options) : base(options)
        {
            this.SetSqlitePageCacheBudget(SqliteExtensions.MainPageCacheBudgetKiB);
        }

        protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        {
            base.OnConfiguring(optionsBuilder);
        }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            modelBuilder.Entity<Bakabase.Modules.Downloader.Cloud.CloudDownloadOwnedCopyDbModel>(t =>
            {
                t.HasIndex(copy => copy.OperationKey).IsUnique();
                t.HasIndex(copy => copy.State);
            });
            modelBuilder.Entity<ProviderSlotDbModel>(t =>
            {
                t.HasIndex(a => new {a.Kind, a.SlotId}).IsUnique();
                t.HasIndex(a => new {a.Kind, a.PluginId});
                t.Property(a => a.IsEnabled).HasDefaultValue(true);
                t.Property(a => a.CreatedAt).HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
                t.Property(a => a.UpdatedAt).HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
            });
            modelBuilder.Entity<PlatformHoldingDbModel>(t =>
            {
                t.HasIndex(a => new {a.SourceSlotId, a.SourceKey}).IsUnique();
                t.HasIndex(a => new {a.SourceSlotId, a.IsHidden});
                t.HasIndex(a => a.ResourceId);
                t.Property(a => a.AcquiredAtUtc).HasConversion(
                    v => v,
                    v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : null);
                t.Property(a => a.CreatedAt).HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
                t.Property(a => a.UpdatedAt).HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
            });
            modelBuilder.Entity<ArtifactOperationDbModel>().HasIndex(x => new {x.IntentKey, x.State});
            modelBuilder.Entity<ArtifactDbModel>().HasIndex(x => new {x.OperationId, x.State});
            modelBuilder.Entity<ArtifactConsumerDbModel>().HasIndex(x => new {x.OperationId, x.ConsumerKey}).IsUnique();
            modelBuilder.Entity<ArtifactConsumerDbModel>().HasIndex(x => new {x.OperationId, x.LeaseUntil});
            modelBuilder.Entity<ArtifactLineageDbModel>().HasIndex(x => new {x.ParentArtifactId, x.ChildArtifactId}).IsUnique();
            modelBuilder.Entity<ArtifactLineageDbModel>().HasIndex(x => x.ChildArtifactId);
            modelBuilder.Entity<ArtifactOperationBindingDbModel>().HasIndex(x => x.OperationId);
            modelBuilder.Entity<ArtifactOperationBindingDbModel>().HasIndex(x => new {x.OwnerKind, x.OwnerId, x.Slot}).IsUnique();
            modelBuilder.Entity<Bakabase.Modules.Downloader.Cloud.CloudOperationDbModel>(t =>
            {
                t.HasIndex(o => o.WorkflowRunId);
                t.HasIndex(o => o.DownloadTaskId).IsUnique();
            });

            modelBuilder.Entity<CollectionMemoTargetDbModel>(t =>
            {
                t.Property(a => a.Name).HasMaxLength(200);
                t.Property(a => a.NormalizedName).HasMaxLength(200);
                t.HasIndex(a => a.NormalizedName).IsUnique();
            });

            modelBuilder.Entity<CollectionMemoRangeDbModel>(t =>
            {
                t.HasOne<CollectionMemoTargetDbModel>().WithMany().HasForeignKey(a => a.TargetId)
                    .OnDelete(DeleteBehavior.Cascade);
                t.HasIndex(a => new {a.TargetId, a.StartAt});
                // SQLite stores no DateTime.Kind. Reapply UTC when reading to keep JSON unambiguous.
                t.Property(a => a.StartAt).HasConversion(v => v,
                    v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : (DateTime?) null);
                t.Property(a => a.EndAt).HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
            });

            modelBuilder.Entity<CollectionMemoSettingsDbModel>(t =>
            {
                t.Property(a => a.Id).ValueGeneratedNever();
                t.ToTable("CollectionMemoSettings", table => table.HasCheckConstraint("CK_CollectionMemoSettings_Singleton", "Id = 1"));
                t.Property(a => a.StartAt).HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
            });

            modelBuilder.Entity<DownloadTaskDbModel>(t =>
            {
                t.HasIndex(a => a.ThirdPartyId);
                t.HasIndex(a => new {a.ThirdPartyId, a.Type});
                t.HasIndex(a => a.Status);
            });

            modelBuilder.Entity<ManagedDownloadTaskDbModel>(t =>
            {
                t.Property(a => a.Id).ValueGeneratedNever();
                t.HasIndex(a => new { a.Provider, a.ProviderTaskId }).IsUnique();
                t.HasIndex(a => a.ParentId);
                t.HasIndex(a => a.WorkflowRunId);
            });

            modelBuilder.Entity<DownloadTaskFileDbModel>(t =>
            {
                t.HasKey(a => new {a.DownloadTaskId, a.Path});
                t.HasOne<DownloadTaskDbModel>().WithMany().HasForeignKey(a => a.DownloadTaskId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<DownloadResultDbModel>(t =>
            {
                t.HasIndex(a => a.DeduplicationKey).IsUnique();
                t.HasIndex(a => new {a.DownloadTaskId, a.SourceKey});
            });

            modelBuilder.Entity<DownloadResultProcessingDbModel>(t =>
            {
                t.HasKey(a => a.DownloadResultId);
                t.Property(a => a.DownloadResultId).ValueGeneratedNever();
            });

            modelBuilder.Entity<DownloadResultOwnerDbModel>(t =>
            {
                t.HasKey(a => a.DownloadTaskId);
                t.HasIndex(a => a.AcquisitionTaskId).IsUnique();
            });

            modelBuilder.Entity<DownloadRecordDbModel>(t =>
            {
                t.HasIndex(a => new {a.ThirdPartyId, a.Key}).IsUnique();
            });

            modelBuilder.Entity<Modules.Text.Abstractions.Models.Db.TextType>(t =>
            {
                // Deliberately not unique on WellKnown: a database written by an earlier build may
                // already hold duplicate builtin rows, and a unique index would fail the schema
                // migration before startup ever got the chance to repair them
                // (see ITextVocabularyService.EnsureBuiltinTypes). Uniqueness is upheld in code.
                t.HasIndex(a => a.WellKnown);
                t.HasIndex(a => a.Name);
            });

            modelBuilder.Entity<Modules.Text.Abstractions.Models.Db.TextEntry>(t =>
            {
                t.HasIndex(a => a.TypeId);
            });

            modelBuilder.Entity<FileRenameEntry>(t =>
            {
                t.HasIndex(a => a.RunId);
                // Apply/undo iterate a run's rows by status; the composite spares a scan per click.
                t.HasIndex(a => new {a.RunId, a.Status});
            });

            modelBuilder.Entity<Modules.Acquisition.Abstractions.Models.Db.AcquisitionLeadDbModel>(t =>
            {
                // A shared link describes exactly one resource. The unique index is what makes
                // importing the same list twice a no-op instead of a pile of duplicates.
                t.HasIndex(a => new {a.Kind, a.Value}).IsUnique();
                t.HasIndex(a => a.ResourceId);
            });

            modelBuilder.Entity<Modules.Acquisition.Abstractions.Models.Db.AcquisitionTaskDbModel>(t =>
            {
                // The acquisitions page opens on "what is happening now", and every resource card
                // asks "is this one being got?" — both are one indexed lookup.
                t.HasIndex(a => a.Status);
                t.HasIndex(a => new {a.DeletedAt, a.Id});
                t.HasIndex(a => a.WorkflowRunId);
                t.HasIndex(a => a.ResourceId);
            });

            modelBuilder.Entity<Modules.Acquisition.Abstractions.Models.Db.ProcessingPlanRevisionDbModel>(t =>
            {
                // Competing append operations for the same expected head cannot both commit.
                t.HasIndex(r => new {r.SourceKey, r.Revision}).IsUnique();
            });
            modelBuilder.Entity<Modules.Acquisition.Abstractions.Models.Db.AcquisitionHandoffDbModel>(t =>
            {
                t.HasIndex(h => new {h.SourceModule, h.SourceKind, h.SourceId, h.SourceRevision}).IsUnique();
                t.HasIndex(h => h.Status);
            });

            modelBuilder.Entity<Modules.Collection.Abstractions.Models.Db.CollectionResourceMappingDbModel>(t =>
            {
                // A resource belongs to a collection once. The unique index is what makes adding
                // the same thing twice a no-op rather than a duplicate member.
                t.HasIndex(m => new {m.CollectionId, m.ResourceId}).IsUnique();
                t.HasIndex(m => m.ResourceId);
            });

            modelBuilder.Entity<ResourceMatchSuggestionDbModel>(t =>
            {
                // A pair is asked about once, whatever the answer was — the unique index is what
                // stops a source that lists the same thing every week from asking every week.
                t.HasIndex(s => new {s.ResourceId, s.CandidateResourceId}).IsUnique();
                t.HasIndex(s => s.Status);
            });

            modelBuilder.Entity<PasswordDbModel>(t =>
            {
                t.HasIndex(a => a.LastUsedAt);
                t.HasIndex(a => a.UsedTimes);
            });

            modelBuilder.Entity<CustomPropertyDbModel>(t => { });

            modelBuilder.Entity<CustomPropertyValueDbModel>(t =>
            {
                t.HasIndex(x => new {x.ResourceId});
                t.HasIndex(x => x.PropertyId);
                t.HasIndex(x => new {x.ResourceId, x.PropertyId, x.Scope}).IsUnique();
            });

            modelBuilder.Entity<ReservedPropertyValue>(t =>
            {
                t.HasIndex(x => new {x.ResourceId, x.Scope}).IsUnique();
            });

            modelBuilder.Entity<ResourceDbModel>(r =>
            {
                r.HasIndex(x => x.Path);
                r.HasIndex(x => x.Status);
                // Only the interaction commands change these columns. Whole-row writes from a
                // sync or move may hold an older snapshot and must read the current values back.
                r.Property(x => x.LikeCount).ValueGeneratedOnUpdate();
                r.Property(x => x.FirstSeenInListSessionId).ValueGeneratedOnUpdate();
            });

            modelBuilder.Entity<EnhancementRecord>(er =>
            {
                er.HasIndex(x => x.EnhancerId);
                er.HasIndex(x => x.ResourceId);
                er.HasIndex(x => new {x.EnhancerId, x.ResourceId}).IsUnique();
            });

            modelBuilder.Entity<BulkModificationDbModel>(bm => { });

            modelBuilder.Entity<BulkModificationDiffDbModel>(bmd =>
            {
                bmd.HasIndex(x => new {x.BulkModificationId, x.ResourceId}).IsUnique();
            });

            // HealthScore module tables
            modelBuilder.Entity<HealthScoreProfileDbModel>(t => { });
            modelBuilder.Entity<ResourceHealthScoreDbModel>(t =>
            {
                t.HasKey(x => new { x.ResourceId, x.ProfileId });
                t.HasIndex(x => new { x.ProfileId, x.ProfileHash });
                t.HasIndex(x => x.ResourceId);
            });

            // Preference module tables
            modelBuilder.Entity<PreferenceProfileDbModel>(t => { });
            modelBuilder.Entity<ResourcePreferenceScoreDbModel>(t =>
            {
                t.HasKey(x => new { x.ResourceId, x.ProfileId });
                t.HasIndex(x => x.ProfileId);
                t.HasIndex(x => x.ResourceId);
            });
            modelBuilder.Entity<ResourcePreferenceFeatureCacheDbModel>(t => { });
            modelBuilder.Entity<PreferenceFeedbackDbModel>(t =>
            {
                t.HasIndex(x => x.ResourceId);
                t.HasIndex(x => x.ExternalTargetKey);
                t.HasIndex(x => x.CreatedAt);
            });

            modelBuilder.Entity<PlayHistoryDbModel>(a =>
            {
                a.HasIndex(x => x.ResourceId);
                a.HasIndex(x => x.PlayedAt);
            });

            modelBuilder.Entity<PropertyValueScopePreferenceDbModel>(t =>
            {
                t.HasIndex(x => x.ResourceId);
                t.HasIndex(x => new { x.ResourceId, x.PropertyPool, x.PropertyId }).IsUnique();
            });

            modelBuilder.Entity<ThirdPartyContentTrackerDbModel>(t =>
            {
                t.HasIndex(x => new { x.DomainKey, x.Filter, x.ContentId }).IsUnique();
                t.HasIndex(x => x.DomainKey);
                t.HasIndex(x => x.ViewedAt);
            });

            modelBuilder.Entity<MediaLibraryV2DbModel>(t =>
            {
                // t.Property(x => x.Color); // Optional: add for clarity
            });

            // New tables for media library refactoring
            modelBuilder.Entity<MediaLibraryResourceMappingDbModel>(t =>
            {
                t.HasIndex(x => x.MediaLibraryId);
                t.HasIndex(x => x.ResourceId);
                t.HasIndex(x => new { x.MediaLibraryId, x.ResourceId }).IsUnique();
            });

            modelBuilder.Entity<ResourceProfileDbModel>(t =>
            {
                t.HasIndex(x => x.Priority);
                t.HasIndex(x => x.ResourceScopeId);
                t.HasOne<ResourceScopeDbModel>().WithMany().HasForeignKey(x => x.ResourceScopeId)
                    .OnDelete(DeleteBehavior.Restrict);
            });
            modelBuilder.Entity<ResourceScopeDbModel>(t =>
            {
                t.Property(x => x.Revision).IsConcurrencyToken();
            });
            modelBuilder.Entity<ResourceProcessingJobDbModel>(t =>
            {
                t.Property(x => x.Version).IsConcurrencyToken();
                t.HasIndex(x => new {x.Role, x.State, x.UpdatedAtUtc});
                t.HasIndex(x => new {x.OwnerId, x.OwnerEpoch, x.ResourceId});
                t.HasIndex(x => x.JobId);
            });

            modelBuilder.Entity<PathMarkDbModel>(t =>
            {
                t.HasIndex(x => x.Path);
                t.HasIndex(x => x.SyncStatus);
                t.HasIndex(x => x.IsDeleted);
                t.HasIndex(x => new { x.Path, x.Type, x.Priority });
            });

            // PathMark effect tracking tables
            modelBuilder.Entity<ResourceMarkEffectDbModel>(t =>
            {
                t.HasIndex(x => x.MarkId);
                t.HasIndex(x => x.Path);
                t.HasIndex(x => new { x.MarkId, x.Path }).IsUnique();
            });

            modelBuilder.Entity<PropertyMarkEffectDbModel>(t =>
            {
                t.HasIndex(x => x.MarkId);
                t.HasIndex(x => new { x.PropertyPool, x.PropertyId, x.ResourceId });
                t.HasIndex(x => new { x.MarkId, x.PropertyPool, x.PropertyId, x.ResourceId }).IsUnique();
            });

            // AI module tables
            modelBuilder.Entity<AiProviderDbModel>(t =>
            {
                t.HasIndex(x => x.Kind);
                t.HasIndex(x => x.IsEnabled);
                t.HasIndex(x => x.LlmEnabled);
                t.HasIndex(x => x.AigcEnabled);
            });

            modelBuilder.Entity<LlmUsageLogDbModel>(t =>
            {
                t.HasIndex(x => x.ProviderConfigId);
                t.HasIndex(x => x.CreatedAt);
                t.HasIndex(x => x.Feature);
                t.HasIndex(x => x.CacheHit);
            });

            modelBuilder.Entity<LlmCallCacheEntryDbModel>(t =>
            {
                t.HasIndex(x => x.CacheKey).IsUnique();
                t.HasIndex(x => x.ExpiresAt);
            });

            modelBuilder.Entity<AiFeatureConfigDbModel>(t =>
            {
                t.HasIndex(x => x.Feature).IsUnique();
            });

            modelBuilder.Entity<ChatConversationDbModel>(t =>
            {
                t.HasIndex(x => x.CreatedAt);
                t.HasIndex(x => x.IsArchived);
            });

            modelBuilder.Entity<ChatMessageDbModel>(t =>
            {
                t.HasIndex(x => x.ConversationId);
                t.HasIndex(x => new { x.ConversationId, x.CreatedAt });
            });

            modelBuilder.Entity<LlmToolConfigDbModel>(t =>
            {
                t.HasIndex(x => x.ToolName).IsUnique();
            });

            // AIGC tables
            modelBuilder.Entity<AigcGeneratorDbModel>(t =>
            {
                t.HasIndex(x => x.ProviderId);
                t.HasIndex(x => x.IsEnabled);
            });

            modelBuilder.Entity<AigcGeneratorPropertyPresetDbModel>(t =>
            {
                t.HasIndex(x => x.GeneratorId);
                t.HasIndex(x => new { x.GeneratorId, x.Pool, x.PropertyId }).IsUnique();
            });

            modelBuilder.Entity<AigcGenerationRunDbModel>(t =>
            {
                t.HasIndex(x => x.GeneratorId);
                t.HasIndex(x => x.Status);
                t.HasIndex(x => x.CreatedAt);
            });

            modelBuilder.Entity<AigcArtifactDbModel>(t =>
            {
                t.HasIndex(x => x.RunId);
                t.HasIndex(x => x.GeneratorId);
                t.HasIndex(x => x.ResourceId);
            });

            // Resource source link table
            modelBuilder.Entity<ResourceSourceLinkDbModel>(t =>
            {
                t.HasIndex(x => x.ResourceId);
                t.HasIndex(x => new { x.Source, x.SourceKey });
                t.HasIndex(x => new { x.ResourceId, x.Source, x.SourceKey }).IsUnique();
            });

            // A work may have multiple local variants, so identity uniqueness is per resource.
            modelBuilder.Entity<ResourceExternalIdentityDbModel>(t =>
            {
                t.HasIndex(x => x.ResourceId);
                t.HasIndex(x => new { x.ThirdPartyId, x.ExternalId });
                t.HasIndex(x => new { x.ResourceId, x.ThirdPartyId, x.ExternalId }).IsUnique();
            });

            // Resource source tables
            modelBuilder.Entity<SteamAppDbModel>(t =>
            {
                t.HasIndex(x => x.AppId).IsUnique();
                t.HasIndex(x => x.ResourceId);
            });

            modelBuilder.Entity<DLsiteWorkDbModel>(t =>
            {
                t.HasIndex(x => x.WorkId).IsUnique();
                t.HasIndex(x => x.ResourceId);
            });

            modelBuilder.Entity<ExHentaiGalleryDbModel>(t =>
            {
                t.HasIndex(x => new { x.GalleryId, x.GalleryToken }).IsUnique();
                t.HasIndex(x => x.ResourceId);
            });

            // DataCard module tables
            modelBuilder.Entity<DataCardTypeDbModel>(t => { });

            modelBuilder.Entity<DataCardDbModel>(t =>
            {
                t.HasIndex(x => x.TypeId);
            });

            modelBuilder.Entity<DataCardPropertyValueDbModel>(t =>
            {
                t.HasIndex(x => x.CardId);
                t.HasIndex(x => x.PropertyId);
                t.HasIndex(x => new { x.PropertyId, x.Value });
                t.HasIndex(x => new { x.CardId, x.PropertyId, x.Scope }).IsUnique();
            });

            // Comparison module tables
            modelBuilder.Entity<ComparisonPlanDbModel>(t =>
            {
                t.HasIndex(x => x.Name);
                t.HasIndex(x => x.CreatedAt);
            });

            modelBuilder.Entity<ComparisonRuleDbModel>(t =>
            {
                t.HasIndex(x => x.PlanId);
                t.HasIndex(x => new { x.PlanId, x.Order });
            });

            modelBuilder.Entity<ComparisonResultGroupDbModel>(t =>
            {
                t.HasIndex(x => x.PlanId);
                t.HasIndex(x => x.MemberCount);
                t.HasIndex(x => new { x.PlanId, x.MemberCount });
            });

            modelBuilder.Entity<ComparisonResultGroupMemberDbModel>(t =>
            {
                t.HasIndex(x => x.GroupId);
                t.HasIndex(x => x.ResourceId);
                t.HasIndex(x => new { x.GroupId, x.ResourceId }).IsUnique();
            });

            modelBuilder.Entity<ComparisonResultPairDbModel>(t =>
            {
                t.HasIndex(x => x.GroupId);
                t.HasIndex(x => new { x.Resource1Id, x.Resource2Id });
                t.HasIndex(x => new { x.GroupId, x.Resource1Id, x.Resource2Id }).IsUnique();
            });

            // Notification module table
            modelBuilder.Entity<NotificationDbModel>(t =>
            {
                t.HasIndex(x => x.CreatedAt);
                t.HasIndex(x => x.ReadAt);
                t.HasIndex(x => x.Source);
            });

            // Subscription module tables
            modelBuilder.Entity<SubscriptionDbModel>(t =>
            {
                t.HasIndex(x => x.Kind);
                t.HasIndex(x => x.Enabled);
            });

            modelBuilder.Entity<SubscriptionSnapshotDbModel>(t =>
            {
                t.HasKey(x => x.SubscriptionId);
                // SubscriptionId mirrors Subscriptions.Id — never auto-generated.
                t.Property(x => x.SubscriptionId).ValueGeneratedNever();
            });

            // Workflow module tables
            modelBuilder.Entity<WorkflowDefinitionDbModel>(t =>
            {
                t.HasIndex(x => x.TriggerKind);
                t.HasIndex(x => x.Enabled);
            });

            modelBuilder.Entity<WorkflowActivityDbModel>(t =>
            {
                t.HasIndex(x => x.WorkflowDefinitionId);
                t.HasIndex(x => new { x.WorkflowDefinitionId, x.Order });
            });

            modelBuilder.Entity<WorkflowRunDbModel>(t =>
            {
                t.HasMany(x => x.Sources).WithOne().HasForeignKey(x => x.WorkflowRunId).OnDelete(DeleteBehavior.Cascade);
                t.HasMany(x => x.NodeExecutions).WithOne().HasForeignKey(x => x.WorkflowRunId).OnDelete(DeleteBehavior.Cascade);
                t.HasIndex(x => x.WorkflowDefinitionId);
                t.HasIndex(x => x.Status);
                t.HasIndex(x => x.StartedAt);
            });

            modelBuilder.Entity<WorkflowRunSourceDbModel>(t =>
            {
                t.HasIndex(x => new {x.Module, x.EntityKind, x.EntityId, x.Revision, x.ResultKey});
                t.HasIndex(x => new {x.WorkflowRunId, x.Module, x.EntityKind, x.EntityId, x.Revision, x.ResultKey}).IsUnique();
            });

            modelBuilder.Entity<WorkflowNodeExecutionDbModel>(t =>
            {
                t.HasIndex(x => new {x.WorkflowRunId, x.NodeId, x.Attempt}).IsUnique();
                t.HasIndex(x => x.Status);
            });

            modelBuilder.Entity<ResourceMoveRecordDbModel>(t =>
            {
                t.HasIndex(x => x.IdempotencyKey).IsUnique();
                t.Property(x => x.ConflictPolicy).HasDefaultValue("inherit");
                t.HasIndex(x => x.BatchId);
                t.HasIndex(x => x.Status);
                t.HasIndex(x => x.ResourceId);
            });

            // Data sync (spec §4.2). The unique indexes do not span the entity and alias tables: the rule "a key
            // is used once per kind" is DataSyncIdentityStore's (§5.3).
            modelBuilder.Entity<DataSyncEntityDbModel>(t =>
            {
                t.HasIndex(x => new { x.Kind, x.SyncKey }).IsUnique();
                t.HasIndex(x => new { x.Kind, x.LocalKey }).IsUnique().HasFilter("\"DeletedAtUtc\" IS NULL");
                t.HasIndex(x => new { x.Kind, x.Seq });
            });
            modelBuilder.Entity<DataSyncKeyAliasDbModel>(t =>
            {
                t.HasIndex(x => new { x.Kind, x.AliasKey }).IsUnique();
                t.HasIndex(x => new { x.Kind, x.SyncKey });
            });
            modelBuilder.Entity<DataSyncApplyLogDbModel>(t =>
            {
                t.HasIndex(x => x.AppliedAtUtc);
                t.HasIndex(x => x.LinkId);
            });
            modelBuilder.Entity<DataSyncLinkDbModel>(t => t.HasIndex(x => x.PeerNodeId).IsUnique());
            modelBuilder.Entity<DataSyncPeerBaseDbModel>(t =>
            {
                t.HasIndex(x => new { x.LinkId, x.Kind, x.SyncKey }).IsUnique();
                t.HasIndex(x => new { x.LinkId, x.PendingReason }).HasFilter("\"PendingReason\" IS NOT NULL");
            });
            modelBuilder.Entity<DataSyncInboxItemDbModel>(t =>
            {
                // One open item per subject per link, and per subject for items that belong to no link (SQLite
                // treats NULLs as distinct, so the second index covers them).
                t.HasIndex(x => new { x.LinkId, x.Kind, x.SyncKey, x.Type, x.SubjectPath }).IsUnique()
                    .HasFilter("\"ClosedAtUtc\" IS NULL AND \"LinkId\" IS NOT NULL");
                t.HasIndex(x => new { x.Kind, x.SyncKey, x.Type, x.SubjectPath }).IsUnique()
                    .HasFilter("\"ClosedAtUtc\" IS NULL AND \"LinkId\" IS NULL");
                t.HasIndex(x => new { x.Kind, x.SyncKey });
                t.HasIndex(x => x.ClosedAtUtc);
            });
            modelBuilder.Entity<DataSyncReaderDbModel>(t => t.HasKey(x => x.NodeId));
            modelBuilder.Entity<MetadataSourceClockDbModel>(t =>
            {
                t.Property(x => x.Id).ValueGeneratedNever();
                t.ToTable("MetadataSourceClocks", table =>
                    table.HasCheckConstraint("CK_MetadataSourceClocks_Singleton", "Id = 1"));
            });
            modelBuilder.Entity<MetadataSummaryChangeDbModel>(t =>
            {
                t.HasKey(x => new {x.Kind, x.ItemId});
                t.HasIndex(x => x.Revision);
            });
            modelBuilder.Entity<MetadataSourceChangeDbModel>(t =>
            {
                t.Property(x => x.ResourceId).ValueGeneratedNever();
                t.HasIndex(x => x.Revision);
            });
            modelBuilder.Entity<ResourceConsumptionProgressDbModel>(t =>
            {
                t.HasIndex(x => x.ResourceId).IsUnique();
                t.HasIndex(x => x.UpdatedAt);
            });
        }
    }
}
