"use client";

import { useTranslation } from "react-i18next";
import { useState } from "react";
import { ExclamationCircleOutlined } from "@ant-design/icons";

import { Checkbox } from "@/components/bakaui";

type Props = {
  count?: number;
  children?: React.ReactNode;
  deleteFiles?: boolean;
  isDisabled?: boolean;
  onDeleteFilesChange?: (deleteFiles: boolean) => void;
};

const DeleteResourceConfirmContent = ({
  count,
  children,
  deleteFiles: controlled,
  isDisabled,
  onDeleteFilesChange,
}: Props) => {
  const { t } = useTranslation();
  const [internalDeleteFiles, setDeleteFiles] = useState(false);
  const deleteFiles = controlled ?? internalDeleteFiles;

  return (
    <div>
      {count !== undefined && (
        <div className="mb-3 font-bold">
          {t<string>("resource.contextMenu.confirmDeleteCount", { count })}
        </div>
      )}
      <div className={"flex items-start gap-2 p-2 rounded bg-warning-50 text-warning-700 text-sm"}>
        <ExclamationCircleOutlined className={"text-base mt-0.5 shrink-0"} />
        <span>
          {t<string>(
            deleteFiles
              ? "resource.deleteReview.permanentWarning"
              : "resource.contextMenu.deleteDataOnlyWarning",
          )}
        </span>
      </div>
      <div className={"mt-3"}>
        <Checkbox
          isDisabled={isDisabled}
          isSelected={deleteFiles}
          size="sm"
          onValueChange={(v) => {
            setDeleteFiles(v);
            onDeleteFilesChange?.(v);
          }}
        >
          {t<string>("resource.contextMenu.deleteFilesOption")}
        </Checkbox>
      </div>
      {children}
    </div>
  );
};

DeleteResourceConfirmContent.displayName = "DeleteResourceConfirmContent";

export default DeleteResourceConfirmContent;
