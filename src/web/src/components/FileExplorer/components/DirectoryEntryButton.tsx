import { useId, type CSSProperties, type ReactNode } from "react";

import { useTranslation } from "react-i18next";
import { FiChevronRight } from "react-icons/fi";
import { Button } from "@/components/bakaui";
import FileSystemEntryIcon from "@/components/FileSystemEntryIcon";
import { IconType } from "@/sdk/constants";

interface Props {
  name: string;
  path: string;
  isDirectory: boolean;
  expanded: boolean;
  fileCount?: number;
  fileActionIcon?: ReactNode;
  endContent?: ReactNode;
  style?: CSSProperties;
  onPress: () => void;
}

/** A single focusable action for a supplied directory or file. */
export default function DirectoryEntryButton({
  name, path, isDirectory, expanded, fileCount, fileActionIcon, endContent, style, onPress,
}: Props) {
  const { t } = useTranslation();
  const countId = useId();

  return (
    <div
      className="tree-entry flex w-full min-w-0 shrink-0 items-center gap-1 border-b border-[var(--theme-file-processor-entry-divider)]"
      style={style}
    >
      <Button
        aria-describedby={isDirectory && fileCount != null ? countId : undefined}
        aria-expanded={isDirectory ? expanded : undefined}
        aria-label={name}
        className="entry-main flex min-w-0 flex-1 justify-start gap-1.5 rounded-md text-left text-sm"
        data-entry-path={path}
        size="sm"
        title={name}
        variant="light"
        onPress={onPress}
      >
        <span aria-hidden className="flex w-5 shrink-0 justify-center text-default-500">
          {isDirectory && <FiChevronRight className={expanded ? "rotate-90" : undefined} size={16} />}
        </span>
        {!isDirectory && fileActionIcon ? (
          <span aria-hidden className="flex w-[18px] shrink-0 justify-center text-default-500">{fileActionIcon}</span>
        ) : (
          <FileSystemEntryIcon
            expanded={expanded}
            metadataOnly
            path={name}
            size={isDirectory ? 18 : 16}
            type={isDirectory ? IconType.Directory : IconType.Dynamic}
          />
        )}
        <span className={`min-w-0 flex-1 truncate ${isDirectory ? "font-medium" : "font-normal"}`}>{name}</span>
        {isDirectory && fileCount != null && (
          <span className="entry-metadata" id={countId}>{t("fileExplorer.row.fileCount", { count: fileCount })}</span>
        )}
      </Button>
      {endContent && (
        <div
          className="flex shrink-0 items-center pr-1"
          role="presentation"
          onClick={(event) => event.stopPropagation()}
        >
          {endContent}
        </div>
      )}
    </div>
  );
}
