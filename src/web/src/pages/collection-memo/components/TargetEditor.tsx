import type { DestroyableProps } from "@/components/bakaui/types";
import type { CollectionMemoTarget } from "../helpers";

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { isManagedMemoConflict } from "../helpers";

import { Modal } from "@/components/bakaui";
import { Input } from "@/components/bakaui-next/base";

interface Props extends DestroyableProps {
  target?: CollectionMemoTarget;
  ownerName?: string;
  onSave: (name: string) => Promise<void>;
}

const TargetEditor = ({ target, ownerName, onSave, onDestroyed }: Props) => {
  const { t } = useTranslation();
  const [name, setName] = useState(target?.name ?? "");
  const [error, setError] = useState<string>();
  const [changedOnSource, setChangedOnSource] = useState(false);

  return (
    <Modal
      defaultVisible
      useNextActions
      className="bk-tool-dialog bk-memo-target"
      footer={{
        actions: ["ok", "cancel"],
        okProps: { children: t<string>("common.action.save"), isDisabled: changedOnSource },
        cancelProps: { children: t<string>("common.action.cancel") },
      }}
      title={t<string>(
        target ? "collectionMemo.action.editTarget" : "collectionMemo.action.addTarget",
      )}
      onDestroyed={onDestroyed}
      onOk={async () => {
        const trimmed = name.trim();

        if (!trimmed || trimmed.length > 200) {
          const message = t<string>("collectionMemo.validation.name");

          setError(message);
          throw new Error(message);
        }

        setError(undefined);
        try {
          await onSave(trimmed);
        } catch (cause) {
          if (isManagedMemoConflict(cause)) setChangedOnSource(true);
          else setError(t<string>("collectionMemo.error.save"));
          throw cause;
        }
      }}
    >
      {ownerName && (
        <p className="text-xs text-default-500">
          {t("deviceAppearance.source", { name: ownerName })}
        </p>
      )}
      <Input
        isRequired
        errorMessage={
          changedOnSource || error ? (
            <span role="alert">
              {changedOnSource ? t<string>("managedSummary.editChanged") : error}
            </span>
          ) : undefined
        }
        isInvalid={changedOnSource || !!error}
        label={t<string>("collectionMemo.target.label")}
        maxLength={200}
        placeholder={t<string>("collectionMemo.target.placeholder")}
        value={name}
        onValueChange={setName}
      />
    </Modal>
  );
};

export default TargetEditor;
