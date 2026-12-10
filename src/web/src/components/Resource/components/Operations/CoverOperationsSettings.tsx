import type { CoverOperationsOptions, CoverOperationsSelection } from "./coverOperations";

import {
  DeleteOutlined,
  ExportOutlined,
  FireOutlined,
  FolderOpenOutlined,
  PushpinOutlined,
  ReloadOutlined,
  VideoCameraAddOutlined,
} from "@ant-design/icons";
import { AiOutlinePicture } from "react-icons/ai";
import { LuImagePlus } from "react-icons/lu";
import { useTranslation } from "react-i18next";

import { resolveCoverOperations, updateCoverShortcut } from "./coverOperations";

import { Checkbox, Switch } from "@/components/bakaui";

type Props = {
  options?: CoverOperationsOptions;
  onChange: (options: CoverOperationsSelection) => unknown;
};

export default function CoverOperationsSettings({ options, onChange }: Props) {
  const { t } = useTranslation();
  const { showAggregate, directOperations } = resolveCoverOperations(options);
  const shortcuts = [
    { key: "pin", icon: <PushpinOutlined />, label: "resource.display.pinUnpin" },
    { key: "openFolder", icon: <FolderOpenOutlined />, label: "resource.display.openFolder" },
    { key: "enhancements", icon: <FireOutlined />, label: "resource.display.enhancements" },
    { key: "preview", icon: <AiOutlinePicture />, label: "resource.display.preview" },
    { key: "changeCover", icon: <LuImagePlus />, label: "resource.operation.changeCover" },
    {
      key: "addToPlaylist",
      icon: <VideoCameraAddOutlined />,
      label: "resource.display.addToPlaylist",
    },
    { key: "move", icon: <ExportOutlined />, label: "resource.operation.move" },
    { key: "delete", icon: <DeleteOutlined />, label: "common.action.delete" },
    { key: "refreshCache", icon: <ReloadOutlined />, label: "resource.action.refreshCache" },
  ];

  return (
    <section>
      <h3 className="text-sm font-semibold">{t("resource.settings.shortcuts.cover")}</h3>
      <div className="flex items-center justify-between gap-3 border-b border-divider pb-3">
        <div className="min-w-0">
          <div className="text-sm">{t("resource.settings.shortcuts.moreMenu")}</div>
          <p className="mt-1 text-xs text-default-500">
            {t("resource.display.aggregateButtonHint")}
          </p>
        </div>
        <Switch
          isSelected={showAggregate}
          size="sm"
          aria-label={t("resource.display.aggregateButton")}
          onValueChange={(checked) =>
            onChange({
              showAggregateOperations: checked,
              displayOperations: directOperations,
            })
          }
        >
          <span className="sr-only">{t("resource.display.aggregateButton")}</span>
        </Switch>
      </div>
      <div className="mt-3 text-sm">{t("resource.settings.shortcuts.direct")}</div>
      <p className="mt-1 text-xs text-default-500">{t("resource.display.directOperationsHint")}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {shortcuts.map(({ key, icon, label }) => (
          <Checkbox
            key={key}
            className="m-0 rounded-md border border-divider px-2 py-1 data-[selected=true]:border-primary/40 data-[selected=true]:bg-primary/10"
            isSelected={directOperations.includes(key)}
            size="sm"
            onValueChange={(checked) => onChange(updateCoverShortcut(options, key, checked))}
          >
            <span className={`flex items-center gap-1 ${key === "delete" ? "text-danger" : ""}`}>
              <span aria-hidden className="text-base">
                {icon}
              </span>
              {t(label)}
            </span>
          </Checkbox>
        ))}
      </div>
    </section>
  );
}
