import type { BakabaseAbstractionsModelsDomainPathMark } from "@/sdk/Api";
import type { DestroyableProps } from "@/components/bakaui/types";
import type {
  PathMarkType,
  PathMatchMode,
  PropertyValueType,
  PathFilterFsType,
  PropertyPool,
  PathMarkApplyScope,
  PathMarkValueBasePath,
} from "@/sdk/constants";

export type MarkConfigModalProps = {
  librarySetup?: boolean;
  mark?: BakabaseAbstractionsModelsDomainPathMark;
  markType: PathMarkType;
  /** Root path for preview matching (single path) */
  rootPath?: string;
  /** Root paths for preview matching (multiple paths) - takes precedence over rootPath */
  rootPaths?: string[];
  onResourceChangeSaved?: () => void;
  onCopyFrom?: () => void;
  allowTypeChange?: boolean;
  onSave?: (mark: BakabaseAbstractionsModelsDomainPathMark) => Promise<void | boolean> | void;
} & DestroyableProps;

export type QuickMatch = {
  level: number | "all";
  includeChildren?: boolean;
  nameMode: "any" | "equals" | "contains" | "excludes" | "starts" | "ends" | "digits";
  text: string;
};

export interface MarkConfig {
  /** Editor-only shorthand, compiled into the existing layer or regex fields. */
  quick?: QuickMatch;
  unreadable?: boolean;
  matchMode: PathMatchMode;
  layer?: number;
  regex?: string;
  applyScope?: PathMarkApplyScope;
  // For Property type
  propertyPool?: PropertyPool;
  propertyId?: number;
  valueType?: PropertyValueType;
  fixedValue?: string;
  valueMatchMode?: PathMatchMode;
  valueBasePath?: PathMarkValueBasePath;
  valueLayer?: number;
  valueRegex?: string;
  valueRegexMatchesResourcePath?: boolean;
  // For Resource type
  fsTypeFilter?: PathFilterFsType;
  extensions?: string[];
  extensionGroupIds?: number[];
  isResourceBoundary?: boolean;
  // For MediaLibrary type
  mediaLibraryId?: number;
  mediaLibraryIds?: number[];
  mediaLibraryValueType?: PropertyValueType;
  layerToMediaLibrary?: number;
  regexToMediaLibrary?: string;
}
