import {
  AiOutlineDashboard,
  AiOutlinePicture,
  AiOutlineAppstoreAdd,
  AiOutlineControl,
  AiOutlineRadarChart,
  AiOutlineUngroup,
  AiOutlineForm,
  AiOutlineBranches,
  AiOutlineFieldString,
  AiOutlineHistory,
  AiOutlineAppstore,
  AiOutlineInteraction,
  AiOutlineFileText,
  AiOutlineTool,
  AiOutlineSetting,
  AiOutlineDatabase,
  AiOutlineHdd,
  AiOutlineCode,
  AiOutlineDownload,
  AiOutlineSwap,
  AiOutlineSync,
  AiOutlineEdit,
  AiOutlineBug,
  AiOutlineTags,
  AiOutlineFilter,
  AiOutlineDiff,
  AiOutlineRobot,
  AiOutlineBarChart,
  AiOutlineAudit,
  AiOutlineBell,
  AiOutlineCloudServer,
  AiOutlineCloudDownload,
  AiOutlineFolderOpen,
  AiOutlinePartition,
  AiOutlineLaptop,
  AiOutlineNodeIndex,
  AiOutlineApartment,
} from "react-icons/ai";
import { lazy } from "react";
import { MdOutlineArticle, MdVideoLibrary } from "react-icons/md";
import { TbToolsKitchen } from "react-icons/tb";
import { LuSparkles } from "react-icons/lu";

import WelcomePage from "@/pages/welcome";
import DashboardPage from "@/pages/dashboard";
import ResourcePage from "@/pages/resource/entry";
import MediaLibraryPage from "@/pages/media-library";
import CustomPropertyPage from "@/pages/custom-property";
import ExtensionGroup from "@/pages/extension-group";
import BulkModification2Page from "@/pages/bulk-modification";
import CachePage from "@/pages/cache";
import AliasPage from "@/pages/alias";
import TextPage from "@/pages/text";
import Configuration from "@/pages/configuration";
import ThirdPartyConfiguration from "@/pages/third-party-configuration";
import BackgroundTaskPage from "@/pages/background-task";
import ChangelogPage from "@/pages/changelog";
import Log from "@/pages/log";
import FileProcessorPage from "@/pages/file-processor";
import DownloaderPage from "@/pages/downloader";
import FileMoverPage from "@/pages/file-mover";
import FileNameModifier from "@/pages/file-name-modifier";
import PostParserPage from "@/pages/post-parser";
import CollectionMemoPage from "@/pages/collection-memo";
import ResourceProfilePage from "@/pages/resource-profile";
import PathRuleConfigPage from "@/pages/path-mark-config";
import PathMarksPage from "@/pages/path-marks";
import ProfilerPage from "@/pages/profiler";
import OtherDevicesPage from "@/pages/other-devices";
import ClientPathMappingPage from "@/pages/client-path-mapping";
import ComparisonPage from "@/pages/comparison";
import AiConfigurationPage from "@/pages/ai-configuration";
import ChatPage from "@/pages/chat";
import AiUsagePage from "@/pages/ai-usage";
import AiAuditLogPage from "@/pages/ai-audit-log";
import AiCachePage from "@/pages/ai-cache";
import AigcConfigsPage from "@/pages/aigc-configs";
import AigcRecordsPage from "@/pages/aigc-records";
import SteamAppsPage from "@/pages/steam-apps";
import DLsiteWorksPage from "@/pages/dlsite-works";
import ExHentaiGalleriesPage from "@/pages/exhentai-galleries";
import DataCardPage from "@/pages/data-card";
import HealthScorePage from "@/pages/health-score";
import PreferencePage from "@/pages/preference";
import SubscriptionPage from "@/pages/subscription";
import AcquisitionPage from "@/pages/acquisition";
import CollectionPage from "@/pages/collection";
import CollectionDetailPage from "@/pages/collection/detail";
import WorkflowPage from "@/pages/workflow";
import WorkflowEditorPage from "@/pages/workflow/editor";
import { SteamIcon, DLsiteIcon, ExHentaiIcon } from "@/components/SourceIcons";
import { ResourceSource } from "@/sdk/constants";
import { ProviderSlotKind } from "@/stores/plugins";

const BtDownloadsPage = lazy(() => import("@/pages/bt-downloads"));
const PluginsPage = lazy(() => import("@/pages/plugins"));
const PlatformHoldingsPage = lazy(() => import("@/pages/platform-holdings"));
const ResourceNamingPage = lazy(() => import("@/pages/resource-naming"));
const DataSyncPage = lazy(() => import("@/features/data-sync/DataSyncPage"));
const DependenciesRedirect = lazy(() => import("@/components/Dependency/DependenciesRedirect"));

// Lazy load test page to avoid circular dependency
const Test = lazy(() => import("@/pages/test"));
const FederationDevicesPage = lazy(() => import("@/features/federation/DevicesPage"));
const FederationDeviceMapPage = lazy(() => import("@/features/federation/DeviceMapPage"));

export interface RouteMenuItem {
  name: string;
  path?: string;
  component?: React.ComponentType<any>;
  icon?: any;
  layout?: "basic" | "blank";
  children?: RouteMenuItem[];
  isBeta?: boolean;
  isDeprecated?: boolean;
  menu?: boolean;
  /**
   * Hidden unless this window is the desktop app showing a server it manages (PureClient).
   * Evaluated when the menu renders rather than when this module loads: the answer arrives
   * from the context call, which has not happened yet at import time.
   */
  pureClientOnly?: boolean;
  /** Requires this server's federation capability; desktop relay windows use their local device instead. */
  localNodeOnly?: boolean;
  /** Hidden when the plugin owning this provider slot is disabled or uninstalled. */
  requiredPluginSlot?: { kind: number; slotId: number };
}

export const routesMenuConfig: RouteMenuItem[] = [
  {
    name: "menu.welcome",
    path: "/welcome",
    component: WelcomePage,
    layout: "blank",
    menu: false,
  },
  {
    name: "menu.dashboard",
    path: "/",
    component: DashboardPage,
    icon: AiOutlineDashboard,
    layout: "basic",
    menu: true,
  },
  {
    name: "menu.resource",
    path: "/resource",
    component: ResourcePage,
    icon: AiOutlinePicture,
    layout: "basic",
    menu: true,
  },
  {
    name: "menu.mediaLibrary",
    icon: MdVideoLibrary,
    menu: true,
    children: [
      {
        name: "menu.mediaLibrary.overview",
        path: "/media-library",
        component: MediaLibraryPage,
        icon: MdVideoLibrary,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.mediaLibrary.setup",
        path: "/path-mark-config",
        component: PathRuleConfigPage,
        icon: AiOutlineControl,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.mediaLibrary.paths",
        path: "/path-marks",
        component: PathMarksPage,
        icon: AiOutlineTags,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.resourceProfile",
        path: "/resource-profile",
        component: ResourceProfilePage,
        icon: AiOutlineFilter,
        layout: "basic",
        menu: true,
        isBeta: false,
      },
      {
        name: "menu.customProperty",
        path: "/customproperty",
        component: CustomPropertyPage,
        icon: AiOutlineRadarChart,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.collection",
        path: "/collections",
        component: CollectionPage,
        icon: AiOutlineFolderOpen,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.collection",
        path: "/collections/detail",
        component: CollectionDetailPage,
        layout: "basic",
        menu: false,
      },
    ],
  },
  {
    name: "menu.tools",
    icon: AiOutlineTool,
    menu: true,
    children: [
      {
        name: "menu.acquisition",
        path: "/acquisitions",
        component: AcquisitionPage,
        icon: AiOutlineCloudDownload,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.downloader",
        path: "/downloader",
        component: DownloaderPage,
        icon: AiOutlineDownload,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.btDownloads",
        path: "/bt-downloads",
        component: BtDownloadsPage,
        icon: AiOutlineCloudDownload,
        layout: "basic",
        menu: false,
      },
      {
        name: "menu.fileProcessor",
        path: "/file-processor",
        component: FileProcessorPage,
        icon: AiOutlineCode,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.fileMover",
        path: "/file-mover",
        component: FileMoverPage,
        icon: AiOutlineSwap,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.bulkModification",
        path: "/bulk-modification",
        component: BulkModification2Page,
        icon: AiOutlineForm,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.comparison",
        path: "/comparison",
        component: ComparisonPage,
        icon: AiOutlineDiff,
        layout: "basic",
        menu: true,
      },
    ],
  },
  {
    name: "menu.otherPlatforms",
    icon: AiOutlineCloudServer,
    menu: true,
    children: [
      {
        name: "menu.platformHoldings",
        path: "/platform-holdings",
        component: PlatformHoldingsPage,
        icon: AiOutlineAppstore,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.steam",
        path: "/steam-apps",
        component: SteamAppsPage,
        icon: SteamIcon,
        layout: "basic",
        menu: true,
        requiredPluginSlot: {
          kind: ProviderSlotKind.ResourceSource,
          slotId: ResourceSource.Steam,
        },
      },
      {
        name: "menu.dlsite",
        path: "/dlsite-works",
        component: DLsiteWorksPage,
        icon: DLsiteIcon,
        layout: "basic",
        menu: true,
        requiredPluginSlot: {
          kind: ProviderSlotKind.ResourceSource,
          slotId: ResourceSource.DLsite,
        },
      },
      {
        name: "menu.exhentai",
        path: "/exhentai-galleries",
        component: ExHentaiGalleriesPage,
        icon: ExHentaiIcon,
        layout: "basic",
        menu: true,
        requiredPluginSlot: {
          kind: ProviderSlotKind.ResourceSource,
          slotId: ResourceSource.ExHentai,
        },
      },
    ],
  },
  {
    name: "menu.ai",
    icon: AiOutlineRobot,
    menu: true,
    children: [
      {
        name: "menu.ai.chat",
        path: "/ai/chat",
        component: ChatPage,
        icon: AiOutlineRobot,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.ai.configuration",
        path: "/ai/configuration",
        component: AiConfigurationPage,
        icon: AiOutlineSetting,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.ai.usage",
        path: "/ai/usage",
        component: AiUsagePage,
        icon: AiOutlineBarChart,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.ai.aigc.configs",
        path: "/aigc/configs",
        component: AigcConfigsPage,
        icon: AiOutlinePicture,
        layout: "basic",
        menu: true,
        isBeta: true,
      },
      {
        name: "menu.ai.aigc.records",
        path: "/aigc/records",
        component: AigcRecordsPage,
        icon: AiOutlineHistory,
        layout: "basic",
        menu: true,
        isBeta: true,
      },
      {
        name: "menu.ai.auditLog",
        path: "/ai/audit-log",
        component: AiAuditLogPage,
        icon: AiOutlineAudit,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.ai.cache",
        path: "/ai/cache",
        component: AiCachePage,
        icon: AiOutlineHdd,
        layout: "basic",
        menu: true,
      },
    ],
  },
  {
    // Connectivity, multi-device management, storage cache, settings, and operational tools.
    name: "menu.system",
    icon: AiOutlineSetting,
    menu: true,
    children: [
      {
        name: "federation.devices.title",
        path: "/federation/devices",
        component: FederationDevicesPage,
        icon: AiOutlineLaptop,
        layout: "basic",
        localNodeOnly: true,
      },
      {
        name: "federation.map.title",
        path: "/federation/map",
        component: FederationDeviceMapPage,
        icon: AiOutlineApartment,
        layout: "basic",
        localNodeOnly: true,
      },
      {
        name: "menu.dataSync",
        path: "/data-sync",
        component: DataSyncPage,
        icon: AiOutlineSync,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.otherDevices",
        path: "/other-devices",
        component: OtherDevicesPage,
        icon: AiOutlineDownload,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.cache",
        path: "/cache",
        component: CachePage,
        icon: AiOutlineHdd,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.configuration",
        path: "/configuration",
        component: Configuration,
        icon: AiOutlineAppstore,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.thirdParty",
        path: "/third-party-configuration",
        component: ThirdPartyConfiguration,
        icon: TbToolsKitchen,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.plugins",
        path: "/plugins",
        component: PluginsPage,
        icon: AiOutlineAppstoreAdd,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.backgroundTask",
        path: "/background-task",
        component: BackgroundTaskPage,
        icon: AiOutlineInteraction,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.performanceProfiler",
        path: "/profiler",
        component: ProfilerPage,
        icon: AiOutlineRadarChart,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.log",
        path: "/log",
        component: Log,
        icon: AiOutlineFileText,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.changelog",
        path: "/changelog",
        component: ChangelogPage,
        icon: AiOutlineHistory,
        layout: "basic",
        menu: true,
      },
    ],
  },
  {
    name: "menu.advancedTools",
    icon: AiOutlineDatabase,
    menu: true,
    children: [
      {
        name: "resourceNaming.title",
        path: "/resource-naming",
        component: ResourceNamingPage,
        icon: AiOutlineForm,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.fileNameModifier",
        path: "/file-name-modifier",
        component: FileNameModifier,
        icon: AiOutlineEdit,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.text",
        path: "/text",
        component: TextPage,
        icon: AiOutlineFieldString,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.alias",
        path: "/alias",
        component: AliasPage,
        icon: AiOutlineBranches,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.extensionGroup",
        path: "/extension-group",
        component: ExtensionGroup,
        icon: AiOutlineUngroup,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.dataCard",
        path: "/data-card",
        component: DataCardPage,
        icon: AiOutlineAppstoreAdd,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.healthScore",
        path: "/health-score",
        component: HealthScorePage,
        icon: AiOutlineRadarChart,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.preference",
        path: "/preference",
        component: PreferencePage,
        icon: LuSparkles,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.postParser",
        path: "/post-parser",
        component: PostParserPage,
        icon: MdOutlineArticle,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.collectionMemo",
        path: "/collection-memo",
        component: CollectionMemoPage,
        icon: AiOutlineHistory,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.subscription",
        path: "/subscriptions",
        component: SubscriptionPage,
        icon: AiOutlineBell,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.workflow",
        path: "/workflows",
        component: WorkflowPage,
        icon: AiOutlinePartition,
        layout: "basic",
        menu: true,
      },
      {
        name: "menu.workflowEditor",
        path: "/workflows/editor",
        component: WorkflowEditorPage,
        layout: "basic",
        menu: false,
      },
    ],
  },
  {
    name: "menu.dependencies",
    path: "/dependencies",
    component: DependenciesRedirect,
    layout: "basic",
    menu: false,
  },
  {
    // The controlling desktop settings now live beside the top device switcher. Keep
    // this relay-only route registered for that entry and existing bookmarks.
    name: "menu.client.thisComputer",
    icon: AiOutlineLaptop,
    menu: false,
    pureClientOnly: true,
    children: [
      {
        name: "menu.client.pathMapping",
        path: "/client-path-mapping",
        component: ClientPathMappingPage,
        icon: AiOutlineNodeIndex,
        layout: "basic",
        menu: true,
      },
    ],
  },
  {
    name: "menu.test",
    path: "/test",
    component: Test,
    icon: AiOutlineBug,
    layout: "basic",
    // Allow deployed test instances to show component demos without a dev server.
    menu: import.meta.env.DEV || import.meta.env.VITE_ENABLE_TEST_PAGE === "true",
  },
];
