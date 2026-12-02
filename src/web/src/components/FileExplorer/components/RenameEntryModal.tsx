import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DestroyableProps } from "@/components/bakaui/types";
import { Input, Modal } from "@/components/bakaui";
import type { Entry } from "@/core/models/FileExplorer/Entry";
import BApi from "@/sdk/BApi";

export default function RenameEntryModal({ entry, onRenamed, onDestroyed }: DestroyableProps & {
  entry: Entry; onRenamed: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(entry.name);
  return (
    <Modal defaultVisible keepOpenOnFalse size="sm" title={t("fileExplorer.contextMenu.rename")} onDestroyed={onDestroyed}
      footer={{ actions: ["ok", "cancel"], okProps: { isDisabled: !name.trim() || name === entry.name } }}
      onOk={async () => {
        if (!name.trim() || name === entry.name) return false;
        const response = await BApi.file.renameFile({ fullname: entry.path, newName: name });
        if (response.code) return false;
        onRenamed();
      }}>
      <Input
        // eslint-disable-next-line jsx-a11y/no-autofocus -- Opening Rename explicitly focuses the filename for editing.
        autoFocus aria-label={t("fileExplorer.contextMenu.rename")} value={name} onValueChange={setName}
        onFocus={event => {
          const extension = entry.isDirectoryOrDrive ? -1 : entry.name.lastIndexOf(".");
          event.target.setSelectionRange(0, extension > 0 ? extension : entry.name.length);
        }} />
    </Modal>
  );
}
