import i18n from "i18next";
import { initReactI18next } from "react-i18next";

// Modular imports - English
import enAcquire from "@/locales/en/components/acquire.json";
import enCloudDownload from "@/locales/en/pages/cloudDownload.json";
import enCommon from "@/locales/en/common.json";
import enValidation from "@/locales/en/validation.json";
import enErrors from "@/locales/en/errors.json";
import enStatus from "@/locales/en/status.json";
import enDatetime from "@/locales/en/datetime.json";
import enEnums from "@/locales/en/enums.json";

// English - Pages
import enDashboard from "@/locales/en/pages/dashboard.json";
import enResource from "@/locales/en/pages/resource.json";
import enConfiguration from "@/locales/en/pages/configuration.json";
import enBtDownloads from "@/locales/en/pages/btDownloads.json";
import enDownloader from "@/locales/en/pages/downloader.json";
import enFileProcessor from "@/locales/en/pages/fileProcessor.json";
import enMediaLibrary from "@/locales/en/pages/mediaLibrary.json";
import enPathMark from "@/locales/en/pages/pathMark.json";
import enResourceProfile from "@/locales/en/pages/resourceProfile.json";
import enBulkModification from "@/locales/en/pages/bulkModification.json";
import enAlias from "@/locales/en/pages/alias.json";
import enCustomProperty from "@/locales/en/pages/customProperty.json";
import enBackgroundTask from "@/locales/en/pages/backgroundTask.json";
import enCache from "@/locales/en/pages/cache.json";
import enFileNameModifier from "@/locales/en/pages/fileNameModifier.json";
import enFileMover from "@/locales/en/pages/fileMover.json";
import enLog from "@/locales/en/pages/log.json";
import enPlayHistory from "@/locales/en/pages/playHistory.json";
import enWelcome from "@/locales/en/pages/welcome.json";
import enThirdParty from "@/locales/en/pages/thirdParty.json";
import enThirdPartyIntegration from "@/locales/en/pages/thirdPartyIntegration.json";
import enThirdPartyConfiguration from "@/locales/en/pages/thirdPartyConfiguration.json";
import enExtensionGroup from "@/locales/en/pages/extensionGroup.json";
import enText from "@/locales/en/pages/text.json";
import enPostParser from "@/locales/en/pages/postParser.json";
import enPostMedia from "@/locales/en/components/postMedia.json";
import enPathMarks from "@/locales/en/pages/pathMarks.json";
import enPathMarkConfig from "@/locales/en/pages/pathMarkConfig.json";
import enPathMarkValues from "@/locales/en/pages/pathMarkValues.json";
import enPathMarkGuided from "@/locales/en/pages/pathMarkGuided.json";
import enPathMarkSample from "@/locales/en/pages/pathMarkSample.json";
import enPathMarkCopy from "@/locales/en/pages/pathMarkCopy.json";
import enComparisonPreferences from "@/locales/en/pages/comparisonPreferences.json";
import enComparison from "@/locales/en/pages/comparison.json";
import enClientPathMapping from "@/locales/en/pages/clientPathMapping.json";
import enResourceSource from "@/locales/en/pages/resourceSource.json";
import enDataCard from "@/locales/en/pages/dataCard.json";
import enHealthScore from "@/locales/en/pages/healthScore.json";
import enPreference from "@/locales/en/pages/preference.json";
import enAvSources from "@/locales/en/pages/avSources.json";
import enSubscription from "@/locales/en/pages/subscription.json";
import enWorkflow from "@/locales/en/pages/workflow.json";
import enWorkflowArtifactBrowser from "@/locales/en/pages/workflowArtifactBrowser.json";
import enWorkflowFileRecovery from "@/locales/en/pages/workflowFileRecovery.json";
import enWorkflowProcessingEditor from "@/locales/en/pages/workflowProcessingEditor.json";
import enWorkflowTriggers from "@/locales/en/pages/workflowTriggers.json";
import enAcquisition from "@/locales/en/pages/acquisition.json";
import enResourceNaming from "@/locales/en/pages/resourceNaming.json";
import enAcquisitionRecords from "@/locales/en/pages/acquisitionRecords.json";
import enAcquisitionDirectories from "@/locales/en/pages/acquisitionDirectories.json";
import enCollection from "@/locales/en/pages/collection.json";
import enCollectionMemo from "@/locales/en/pages/collectionMemo.json";
import enFederation from "@/locales/en/pages/federation.json";
import enManagedMappings from "@/locales/en/pages/managedMappings.json";
import enDeviceAppearance from "@/locales/en/components/deviceAppearance.json";
import enSyncConflictSelection from "@/locales/en/components/syncConflictSelection.json";
import enProfiles from "@/locales/en/pages/profiles.json";
import enDataSync from "@/locales/en/pages/dataSync.json";
import enPlugins from "@/locales/en/pages/plugins.json";
import enPlatformHoldings from "@/locales/en/pages/platformHoldings.json";

// English - Components
import enFileExplorer from "@/locales/en/components/fileExplorer.json";
import enFolderSelector from "@/locales/en/components/folderSelector.json";
import enResourceFilter from "@/locales/en/components/resourceFilter.json";
import enEnhancer from "@/locales/en/components/enhancer.json";
import enProperty from "@/locales/en/components/property.json";
import enMediaPlayer from "@/locales/en/components/mediaPlayer.json";
import enResourceComponent from "@/locales/en/components/resource.json";
import enResourceUsage from "@/locales/en/components/resourceUsage.json";
import enToolExecution from "@/locales/en/components/toolExecution.json";
import enFloatingAssistant from "@/locales/en/components/floatingAssistant.json";
import enCookieValidator from "@/locales/en/components/cookieValidator.json";
import enFileSystemSelector from "@/locales/en/components/fileSystemSelector.json";
import enFileChangePreview from "@/locales/en/components/fileChangePreview.json";
import enPlaylist from "@/locales/en/components/playlist.json";
import enResourceTransfer from "@/locales/en/components/resourceTransfer.json";
import enResourceMove from "@/locales/en/components/resourceMove.json";
import enBakaChat from "@/locales/en/components/bakaChat.json";
import enNotificationCenter from "@/locales/en/components/notificationCenter.json";
import enHelpCenter from "@/locales/en/components/helpCenter.json";
import enHelpCollection from "@/locales/en/components/helpCollection.json";
import enHelpCollectionMemo from "@/locales/en/components/helpCollectionMemo.json";
import enHelpResourceNaming from "@/locales/en/components/helpResourceNaming.json";
import enResourceNamingGroups from "@/locales/en/pages/resourceNamingGroups.json";
import enHelpSubscription from "@/locales/en/components/helpSubscription.json";
import enHelpAcquisition from "@/locales/en/components/helpAcquisition.json";
import enHelpMultiDevice from "@/locales/en/components/helpMultiDevice.json";
import enHelpDataSync from "@/locales/en/components/helpDataSync.json";
import enNotices from "@/locales/en/components/notices.json";
import enNavigationEditor from "@/locales/en/components/navigationEditor.json";
import enMainNavigation from "@/locales/en/components/mainNavigation.json";

// New modular imports - Chinese
import cnAcquire from "@/locales/cn/components/acquire.json";
import cnCloudDownload from "@/locales/cn/pages/cloudDownload.json";
import cnCommon from "@/locales/cn/common.json";
import cnValidation from "@/locales/cn/validation.json";
import cnErrors from "@/locales/cn/errors.json";
import cnStatus from "@/locales/cn/status.json";
import cnDatetime from "@/locales/cn/datetime.json";
import cnEnums from "@/locales/cn/enums.json";

// Chinese - Pages
import cnDashboard from "@/locales/cn/pages/dashboard.json";
import cnResource from "@/locales/cn/pages/resource.json";
import cnConfiguration from "@/locales/cn/pages/configuration.json";
import cnBtDownloads from "@/locales/cn/pages/btDownloads.json";
import cnDownloader from "@/locales/cn/pages/downloader.json";
import cnFileProcessor from "@/locales/cn/pages/fileProcessor.json";
import cnMediaLibrary from "@/locales/cn/pages/mediaLibrary.json";
import cnPathMark from "@/locales/cn/pages/pathMark.json";
import cnResourceProfile from "@/locales/cn/pages/resourceProfile.json";
import cnBulkModification from "@/locales/cn/pages/bulkModification.json";
import cnAlias from "@/locales/cn/pages/alias.json";
import cnCustomProperty from "@/locales/cn/pages/customProperty.json";
import cnBackgroundTask from "@/locales/cn/pages/backgroundTask.json";
import cnCache from "@/locales/cn/pages/cache.json";
import cnFileNameModifier from "@/locales/cn/pages/fileNameModifier.json";
import cnFileMover from "@/locales/cn/pages/fileMover.json";
import cnLog from "@/locales/cn/pages/log.json";
import cnPlayHistory from "@/locales/cn/pages/playHistory.json";
import cnWelcome from "@/locales/cn/pages/welcome.json";
import cnThirdParty from "@/locales/cn/pages/thirdParty.json";
import cnThirdPartyIntegration from "@/locales/cn/pages/thirdPartyIntegration.json";
import cnThirdPartyConfiguration from "@/locales/cn/pages/thirdPartyConfiguration.json";
import cnExtensionGroup from "@/locales/cn/pages/extensionGroup.json";
import cnText from "@/locales/cn/pages/text.json";
import cnPostParser from "@/locales/cn/pages/postParser.json";
import cnPostMedia from "@/locales/cn/components/postMedia.json";
import cnPathMarks from "@/locales/cn/pages/pathMarks.json";
import cnPathMarkConfig from "@/locales/cn/pages/pathMarkConfig.json";
import cnPathMarkValues from "@/locales/cn/pages/pathMarkValues.json";
import cnPathMarkGuided from "@/locales/cn/pages/pathMarkGuided.json";
import cnPathMarkSample from "@/locales/cn/pages/pathMarkSample.json";
import cnPathMarkCopy from "@/locales/cn/pages/pathMarkCopy.json";
import cnComparisonPreferences from "@/locales/cn/pages/comparisonPreferences.json";
import cnComparison from "@/locales/cn/pages/comparison.json";
import cnClientPathMapping from "@/locales/cn/pages/clientPathMapping.json";
import cnResourceSource from "@/locales/cn/pages/resourceSource.json";
import cnDataCard from "@/locales/cn/pages/dataCard.json";
import cnHealthScore from "@/locales/cn/pages/healthScore.json";
import cnPreference from "@/locales/cn/pages/preference.json";
import cnAvSources from "@/locales/cn/pages/avSources.json";
import cnSubscription from "@/locales/cn/pages/subscription.json";
import cnWorkflow from "@/locales/cn/pages/workflow.json";
import cnWorkflowArtifactBrowser from "@/locales/cn/pages/workflowArtifactBrowser.json";
import cnWorkflowFileRecovery from "@/locales/cn/pages/workflowFileRecovery.json";
import cnWorkflowProcessingEditor from "@/locales/cn/pages/workflowProcessingEditor.json";
import cnWorkflowTriggers from "@/locales/cn/pages/workflowTriggers.json";
import cnAcquisition from "@/locales/cn/pages/acquisition.json";
import cnResourceNaming from "@/locales/cn/pages/resourceNaming.json";
import cnAcquisitionRecords from "@/locales/cn/pages/acquisitionRecords.json";
import cnAcquisitionDirectories from "@/locales/cn/pages/acquisitionDirectories.json";
import cnCollection from "@/locales/cn/pages/collection.json";
import cnCollectionMemo from "@/locales/cn/pages/collectionMemo.json";
import cnFederation from "@/locales/cn/pages/federation.json";
import cnManagedMappings from "@/locales/cn/pages/managedMappings.json";
import cnDeviceAppearance from "@/locales/cn/components/deviceAppearance.json";
import cnSyncConflictSelection from "@/locales/cn/components/syncConflictSelection.json";
import cnProfiles from "@/locales/cn/pages/profiles.json";
import cnDataSync from "@/locales/cn/pages/dataSync.json";
import cnPlugins from "@/locales/cn/pages/plugins.json";
import cnPlatformHoldings from "@/locales/cn/pages/platformHoldings.json";

// Chinese - Components
import cnFileExplorer from "@/locales/cn/components/fileExplorer.json";
import cnFolderSelector from "@/locales/cn/components/folderSelector.json";
import cnResourceFilter from "@/locales/cn/components/resourceFilter.json";
import cnEnhancer from "@/locales/cn/components/enhancer.json";
import cnProperty from "@/locales/cn/components/property.json";
import cnMediaPlayer from "@/locales/cn/components/mediaPlayer.json";
import cnResourceComponent from "@/locales/cn/components/resource.json";
import cnResourceUsage from "@/locales/cn/components/resourceUsage.json";
import cnToolExecution from "@/locales/cn/components/toolExecution.json";
import cnFloatingAssistant from "@/locales/cn/components/floatingAssistant.json";
import cnCookieValidator from "@/locales/cn/components/cookieValidator.json";
import cnFileSystemSelector from "@/locales/cn/components/fileSystemSelector.json";
import cnFileChangePreview from "@/locales/cn/components/fileChangePreview.json";
import cnPlaylist from "@/locales/cn/components/playlist.json";
import cnResourceTransfer from "@/locales/cn/components/resourceTransfer.json";
import cnResourceMove from "@/locales/cn/components/resourceMove.json";
import cnBakaChat from "@/locales/cn/components/bakaChat.json";
import cnNotificationCenter from "@/locales/cn/components/notificationCenter.json";
import cnHelpCenter from "@/locales/cn/components/helpCenter.json";
import cnHelpCollection from "@/locales/cn/components/helpCollection.json";
import cnHelpCollectionMemo from "@/locales/cn/components/helpCollectionMemo.json";
import cnHelpResourceNaming from "@/locales/cn/components/helpResourceNaming.json";
import cnResourceNamingGroups from "@/locales/cn/pages/resourceNamingGroups.json";
import cnHelpSubscription from "@/locales/cn/components/helpSubscription.json";
import cnHelpAcquisition from "@/locales/cn/components/helpAcquisition.json";
import cnHelpMultiDevice from "@/locales/cn/components/helpMultiDevice.json";
import cnHelpDataSync from "@/locales/cn/components/helpDataSync.json";
import cnNotices from "@/locales/cn/components/notices.json";
import cnNavigationEditor from "@/locales/cn/components/navigationEditor.json";
import cnMainNavigation from "@/locales/cn/components/mainNavigation.json";

// Merge all English resources
const enResources = {
  ...enCloudDownload,
  ...enAcquire,
  ...enCommon,
  ...enValidation,
  ...enErrors,
  ...enStatus,
  ...enDatetime,
  ...enEnums,
  // Pages
  ...enDashboard,
  ...enResource,
  ...enConfiguration,
  ...enDownloader,
  ...enBtDownloads,
  ...enFileProcessor,
  ...enMediaLibrary,
  ...enPathMark,
  ...enResourceProfile,
  ...enBulkModification,
  ...enAlias,
  ...enCustomProperty,
  ...enBackgroundTask,
  ...enCache,
  ...enFileNameModifier,
  ...enFileMover,
  ...enLog,
  ...enPlayHistory,
  ...enWelcome,
  ...enThirdParty,
  ...enThirdPartyIntegration,
  ...enThirdPartyConfiguration,
  ...enExtensionGroup,
  ...enText,
  ...enPostParser,
  ...enPostMedia,
  ...enPathMarks,
  ...enPathMarkConfig,
  ...enPathMarkValues,
  ...enPathMarkGuided,
  ...enPathMarkSample,
  ...enPathMarkCopy,
  ...enComparison,
  ...enComparisonPreferences,
  ...enClientPathMapping,
  ...enResourceSource,
  ...enDataCard,
  ...enHealthScore,
  ...enPreference,
  ...enAvSources,
  ...enSubscription,
  ...enWorkflow,
  ...enWorkflowArtifactBrowser,
  ...enWorkflowFileRecovery,
  ...enWorkflowProcessingEditor,
  ...enWorkflowTriggers,
  ...enAcquisition,
  ...enResourceNaming,
  ...enAcquisitionRecords,
  ...enAcquisitionDirectories,
  ...enCollection,
  ...enCollectionMemo,
  ...enFederation,
  ...enManagedMappings,
  ...enDeviceAppearance,
  ...enSyncConflictSelection,
  ...enProfiles,
  ...enDataSync,
  ...enPlugins,
  ...enPlatformHoldings,
  // Components
  ...enFileExplorer,
  ...enFolderSelector,
  ...enResourceFilter,
  ...enEnhancer,
  ...enProperty,
  ...enMediaPlayer,
  ...enResourceComponent,
  ...enResourceUsage,
  ...enToolExecution,
  ...enFloatingAssistant,
  ...enCookieValidator,
  ...enFileSystemSelector,
  ...enFileChangePreview,
  ...enPlaylist,
  ...enResourceTransfer,
  ...enResourceMove,
  ...enBakaChat,
  ...enNotificationCenter,
  ...enHelpCenter,
  ...enHelpCollection,
  ...enHelpCollectionMemo,
  ...enHelpResourceNaming,
  ...enResourceNamingGroups,
  ...enHelpSubscription,
  ...enHelpAcquisition,
  ...enHelpMultiDevice,
  ...enHelpDataSync,
  ...enNotices,
  ...enNavigationEditor,
  ...enMainNavigation,
};

// Merge all Chinese resources
const cnResources = {
  ...cnCloudDownload,
  ...cnAcquire,
  ...cnCommon,
  ...cnValidation,
  ...cnErrors,
  ...cnStatus,
  ...cnDatetime,
  ...cnEnums,
  // Pages
  ...cnDashboard,
  ...cnResource,
  ...cnConfiguration,
  ...cnDownloader,
  ...cnBtDownloads,
  ...cnFileProcessor,
  ...cnMediaLibrary,
  ...cnPathMark,
  ...cnResourceProfile,
  ...cnBulkModification,
  ...cnAlias,
  ...cnCustomProperty,
  ...cnBackgroundTask,
  ...cnCache,
  ...cnFileNameModifier,
  ...cnFileMover,
  ...cnLog,
  ...cnPlayHistory,
  ...cnWelcome,
  ...cnThirdParty,
  ...cnThirdPartyIntegration,
  ...cnThirdPartyConfiguration,
  ...cnExtensionGroup,
  ...cnText,
  ...cnPostParser,
  ...cnPostMedia,
  ...cnPathMarks,
  ...cnPathMarkConfig,
  ...cnPathMarkValues,
  ...cnPathMarkGuided,
  ...cnPathMarkSample,
  ...cnPathMarkCopy,
  ...cnComparison,
  ...cnComparisonPreferences,
  ...cnClientPathMapping,
  ...cnResourceSource,
  ...cnDataCard,
  ...cnHealthScore,
  ...cnPreference,
  ...cnAvSources,
  ...cnSubscription,
  ...cnWorkflow,
  ...cnWorkflowArtifactBrowser,
  ...cnWorkflowFileRecovery,
  ...cnWorkflowProcessingEditor,
  ...cnWorkflowTriggers,
  ...cnAcquisition,
  ...cnResourceNaming,
  ...cnAcquisitionRecords,
  ...cnAcquisitionDirectories,
  ...cnCollection,
  ...cnCollectionMemo,
  ...cnFederation,
  ...cnManagedMappings,
  ...cnDeviceAppearance,
  ...cnSyncConflictSelection,
  ...cnProfiles,
  ...cnDataSync,
  ...cnPlugins,
  ...cnPlatformHoldings,
  // Components
  ...cnFileExplorer,
  ...cnFolderSelector,
  ...cnResourceFilter,
  ...cnEnhancer,
  ...cnProperty,
  ...cnMediaPlayer,
  ...cnResourceComponent,
  ...cnResourceUsage,
  ...cnToolExecution,
  ...cnFloatingAssistant,
  ...cnCookieValidator,
  ...cnFileSystemSelector,
  ...cnFileChangePreview,
  ...cnPlaylist,
  ...cnResourceTransfer,
  ...cnResourceMove,
  ...cnBakaChat,
  ...cnNotificationCenter,
  ...cnHelpCenter,
  ...cnHelpCollection,
  ...cnHelpCollectionMemo,
  ...cnHelpResourceNaming,
  ...cnResourceNamingGroups,
  ...cnHelpSubscription,
  ...cnHelpAcquisition,
  ...cnHelpMultiDevice,
  ...cnHelpDataSync,
  ...cnNotices,
  ...cnNavigationEditor,
  ...cnMainNavigation,
};

// 只初始化一次，防止热更新或多次 import 时重复初始化
if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: {
      "zh-CN": { translation: cnResources },
      "en-US": { translation: enResources },
      // Legacy aliases for backward compatibility
      cn: { translation: cnResources },
      en: { translation: enResources },
    },
    lng: "en-US", // 默认语言
    fallbackLng: "en-US",
    returnNull: false,
    interpolation: { escapeValue: false },
    parseMissingKeyHandler: (key: string) => key,
    returnObjects: false,
  });
  console.log("i18n initialized");
}

// 开发模式下支持 i18n 资源热更新
// 使用 import.meta.glob 动态监听所有 locale 文件的变化
if (import.meta.hot) {
  // 动态导入所有英文翻译文件
  const enModules = import.meta.glob("./locales/en/**/*.json");

  Object.keys(enModules).forEach((modulePath) => {
    import.meta.hot?.accept(modulePath, (newModule) => {
      if (newModule) {
        i18n.addResourceBundle("en-US", "translation", newModule.default, true, true);
        i18n.addResourceBundle("en", "translation", newModule.default, true, true);
        console.log(`i18n hot updated: ${modulePath}`);
      }
    });
  });

  // 动态导入所有中文翻译文件
  const cnModules = import.meta.glob("./locales/cn/**/*.json");

  Object.keys(cnModules).forEach((modulePath) => {
    import.meta.hot?.accept(modulePath, (newModule) => {
      if (newModule) {
        i18n.addResourceBundle("zh-CN", "translation", newModule.default, true, true);
        i18n.addResourceBundle("cn", "translation", newModule.default, true, true);
        console.log(`i18n hot updated: ${modulePath}`);
      }
    });
  });
}

/**
 * Helper function to convert PascalCase to camelCase
 * @param str - PascalCase string
 * @returns camelCase string
 */
function pascalToCamel(str: string): string {
  return str.charAt(0).toLowerCase() + str.slice(1);
}

/**
 * Get enum translation key by converting old format to new format
 * @param enumType - The enum type (e.g., 'PropertyType', 'ResourceTag', 'Combinator')
 * @param label - The label from constants (PascalCase)
 * @returns The new i18n key
 */
export function getEnumKey(enumType: string, label: string): string {
  // Convert enum type from PascalCase to camelCase
  const camelEnumType = pascalToCamel(enumType);
  // Convert label from PascalCase to camelCase
  const camelLabel = pascalToCamel(label);

  return `enum.${camelEnumType}.${camelLabel}`;
}

export default i18n;
