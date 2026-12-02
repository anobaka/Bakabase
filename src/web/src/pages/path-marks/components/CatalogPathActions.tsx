import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, toast } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { IwFsType } from "@/sdk/constants";

type Props = {
  path: string;
  group?: PathMarkGroup;
  canConfigure: boolean;
  onConfigure: (path: string) => void;
  onDelete: (path: string) => void;
  onChanged: () => void;
};

export default function CatalogPathActions({
  path,
  group,
  canConfigure,
  onConfigure,
  onDelete,
  onChanged,
}: Props) {
  const { t } = useTranslation();
  const [syncing, setSyncing] = useState(false);
  const isDirectory =
    group?.fsType == null || group.fsType === IwFsType.Directory || group.fsType === IwFsType.Drive;
  const sync = async () => {
    if (!group?.marks.length) return;
    setSyncing(true);
    try {
      const response = await BApi.pathMark.startPathMarkSync(group.marks.map((mark) => mark.id));
      if (response.code) throw new Error(response.message);
      toast.success(t("pathMarks.success.syncStarted"));
      onChanged();
    } catch {
      toast.danger(t("pathMarks.error.failedToStartSync"));
    } finally {
      setSyncing(false);
    }
  };
  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(path);
      toast.success(t("pathMarks.success.pathCopied"));
    } catch {
      toast.danger(t("pathMarks.error.copyPath"));
    }
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {group?.exists === false && (
        <p className="basis-full text-xs text-danger">{t("pathMarks.tip.missingPath")}</p>
      )}
      {group?.error && <p className="basis-full text-xs text-warning">{group.error}</p>}
      <Button size="sm" variant="flat" onPress={copyPath}>
        {t("pathMarks.action.copyPath")}
      </Button>
      {canConfigure && isDirectory && (
        <Button size="sm" variant="flat" onPress={() => onConfigure(path)}>
          {t("pathMarks.tip.configureSubPathMarks")}
        </Button>
      )}
      {!!group?.marks.length && (
        <>
          <Button size="sm" variant="flat" isLoading={syncing} onPress={sync}>
            {t("pathMarks.tip.syncAllMarksOnThisPath")}
          </Button>
          <Button size="sm" variant="light" color="danger" onPress={() => onDelete(path)}>
            {t("pathMarks.tip.deleteAllMarksOnThisPath")}
          </Button>
        </>
      )}
    </div>
  );
}
