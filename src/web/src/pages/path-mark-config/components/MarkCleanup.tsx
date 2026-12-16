import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";
import { LuAlertTriangle, LuFolderCheck } from "react-icons/lu";

import { Checkbox, Modal } from "@/components/bakaui";
import { PathMarkType } from "@/sdk/constants";

const labels = {
  [PathMarkType.Resource]: "pathMarkConfig.confirm.cleanupResource",
  [PathMarkType.Property]: "pathMarkConfig.confirm.cleanupProperty",
  [PathMarkType.MediaLibrary]: "pathMarkConfig.confirm.cleanupLibrary",
};

export function MarkCleanupOption({
  type,
  checked,
  onChange,
}: {
  type: PathMarkType;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation();

  return (
    <Checkbox isSelected={checked} onValueChange={onChange}>
      {t(labels[type])}
    </Checkbox>
  );
}

export function ResourceCleanupConfirmation({
  children,
  onClose,
  onConfirm,
}: {
  children?: ReactNode;
  onClose: () => void;
  onConfirm: () => Promise<boolean | void>;
}) {
  const { t } = useTranslation();

  return (
    <Modal
      defaultVisible
      keepOpenOnFalse
      footer={{
        actions: ["cancel", "ok"],
        cancelProps: { children: t("common.action.cancel"), color: "default" },
        okProps: { children: t("pathMarkConfig.confirm.permanentAction"), color: "danger" },
      }}
      title={t("pathMarkConfig.confirm.permanentTitle")}
      onClose={onClose}
      onOk={onConfirm}
    >
      <div className="flex flex-col gap-3 text-sm">
        {children}
        <div className="flex items-start gap-2 rounded-lg bg-danger-50 p-3 leading-6 text-danger-700">
          <LuAlertTriangle aria-hidden className="mt-1 shrink-0 text-base" />
          <span>{t("pathMarkConfig.confirm.permanentBody")}</span>
        </div>
        <p className="flex items-center gap-2 text-default-700">
          <LuFolderCheck aria-hidden className="shrink-0 text-base text-success-600" />
          {t("pathMarkConfig.confirm.filesKept")}
        </p>
      </div>
    </Modal>
  );
}
