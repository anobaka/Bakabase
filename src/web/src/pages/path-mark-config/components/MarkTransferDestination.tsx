import type { DestroyableProps } from "@/components/bakaui/types";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type { MarkTransferMode } from "../hooks/useMarkTransfer";

import { useState } from "react";
import { LuGripVertical, LuFolderInput } from "react-icons/lu";
import { Trans, useTranslation } from "react-i18next";

import { copyModifierLabel } from "../hooks/useMarkTransfer";
import { segmentsOf } from "../utils/markByExample";
import { markPathKey } from "../utils/markPathKey";

import { Modal, Kbd } from "@/components/bakaui";
import { FileSystemSelectorButton } from "@/components/FileSystemSelector";
import { getStandardParentPath } from "@/components/utils";

type Props = DestroyableProps & {
  mark: PathMark;
  mode: MarkTransferMode;
  onTransfer: (mark: PathMark, path: string, mode: MarkTransferMode) => Promise<boolean>;
};

export default function MarkTransferDestination({ mark, mode, onTransfer, onDestroyed }: Props) {
  const { t } = useTranslation();
  const [destination, setDestination] = useState("");
  const title = t(
    mode === "move" ? "pathMarkConfig.inspector.moveTitle" : "pathMarkConfig.inspector.copyTitle",
  );
  const parts = segmentsOf(mark.path);
  const compactPath = parts.length > 3 ? "… / " + parts.slice(-3).join(" / ") : mark.path;

  return (
    <Modal
      defaultVisible
      keepOpenOnFalse
      footer={{
        actions: ["cancel", "ok"],
        cancelProps: { children: t("common.action.cancel"), color: "default" },
        okProps: {
          children: t(mode === "move" ? "fileExplorer.action.move" : "common.action.copy"),
          isDisabled: !destination || markPathKey(destination) === markPathKey(mark.path),
        },
      }}
      title={title}
      onDestroyed={onDestroyed}
      onOk={() => onTransfer(mark, destination, mode)}
    >
      <div className="flex items-start gap-2 rounded-lg bg-primary/5 px-3 py-2.5 text-xs leading-5 text-default-600">
        <LuGripVertical aria-hidden className="mt-0.5 shrink-0 text-base text-primary" />
        <div>
          <div className="font-medium text-foreground">
            <Trans
              components={{ kbd: <Kbd className="mx-1 bg-content1 px-1.5 py-0.5 text-xs" /> }}
              i18nKey="pathMarkConfig.inspector.dragHint"
              values={{ modifier: copyModifierLabel() }}
            />
          </div>
          <p className="mt-1">{t("pathMarkConfig.inspector.dragWhenFar")}</p>
        </div>
      </div>
      <div className="min-w-0">
        <p className="mb-1 text-xs text-default-500">{t("pathMarkConfig.inspector.source")}</p>
        <p className="break-all text-sm" title={mark.path}>
          {compactPath}
        </p>
      </div>
      <FileSystemSelectorButton
        wrapPath
        className="w-full justify-start"
        fileSystemSelectorProps={{
          startPath: getStandardParentPath(mark.path),
          onSelected: (entry) => setDestination(entry.path),
        }}
        startContent={<LuFolderInput aria-hidden className="shrink-0 text-base" />}
      >
        {t("pathMarkConfig.inspector.destination")}
      </FileSystemSelectorButton>
    </Modal>
  );
}
