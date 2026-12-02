import { useTranslation } from "react-i18next";
import { LuLayoutGrid, LuList } from "react-icons/lu";

import type { ExplorerView } from "../useExplorerView";
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger } from "@/components/bakaui";

const modes = [
  { key: "list", label: "fileExplorer.view.list", Icon: LuList },
  { key: "grid", label: "fileExplorer.view.thumbnails", Icon: LuLayoutGrid },
] as const;

export default function ExplorerViewMenu({ view, onChange }: {
  view: ExplorerView;
  onChange: (view: ExplorerView) => void;
}) {
  const { t } = useTranslation();
  const current = view === "list" ? modes[0] : modes[1];
  const label = t("fileExplorer.view.choose", { view: t(current.label) });

  return (
    <Dropdown disableAnimation placement="bottom-end">
      <DropdownTrigger>
        <Button isIconOnly size="sm" radius="sm" variant="light" className="shrink-0"
          aria-label={label} title={label}>
          <current.Icon aria-hidden size={16} />
        </Button>
      </DropdownTrigger>
      <DropdownMenu aria-label={t("fileExplorer.view.menu")} selectionMode="single"
        selectedKeys={[view]} disallowEmptySelection
        onAction={key => { if (key === "list" || key === "grid") onChange(key); }}>
        {modes.map(({ key, label, Icon }) => (
          <DropdownItem key={key} startContent={<Icon aria-hidden size={16} />}>
            {t(label)}
          </DropdownItem>
        ))}
      </DropdownMenu>
    </Dropdown>
  );
}
