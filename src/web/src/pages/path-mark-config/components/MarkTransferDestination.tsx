import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { DestroyableProps } from "@/components/bakaui/types";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type { MarkTransferMode } from "../hooks/useMarkTransfer";
import { Modal } from "@/components/bakaui";
import { FileSystemSelectorButton } from "@/components/FileSystemSelector";
import { getStandardParentPath } from "@/components/utils";
import { markPathKey } from "../utils/markPathKey";

type Props = DestroyableProps & {
  mark: PathMark;
  mode: MarkTransferMode;
  onTransfer: (mark: PathMark, path: string, mode: MarkTransferMode) => Promise<boolean>;
};

export default function MarkTransferDestination({ mark, mode, onTransfer, onDestroyed }: Props) {
  const { t } = useTranslation();
  const [destination, setDestination] = useState("");
  const title = t(
    mode === "move" ? "pathMarkConfig.inspector.moveTo" : "pathMarkConfig.inspector.copyTo",
  );

  return (
    <Modal
      defaultVisible
      keepOpenOnFalse
      title={title}
      onDestroyed={onDestroyed}
      footer={{
        actions: ["cancel", "ok"],
        okProps: {
          children: t(mode === "move" ? "fileExplorer.action.move" : "common.action.copy"),
          isDisabled: !destination || markPathKey(destination) === markPathKey(mark.path),
        },
      }}
      onOk={() => onTransfer(mark, destination, mode)}
    >
      <p className="break-all text-sm text-default-500">{mark.path}</p>
      <FileSystemSelectorButton
        wrapPath
        className="w-full justify-start"
        fileSystemSelectorProps={{
          startPath: getStandardParentPath(mark.path),
          onSelected: (entry) => setDestination(entry.path),
        }}
      >
        {t("pathMarkConfig.inspector.destination")}
      </FileSystemSelectorButton>
    </Modal>
  );
}
