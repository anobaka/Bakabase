"use client";

import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";

import { useResourceOptionsStore } from "@/stores/options";
import { CoverSaveMode, coverSaveModes } from "@/sdk/constants";
import { Button, Tooltip } from "@/components/bakaui";
import { useResourceApi } from "@/features/management/resourceContext";

type Props = {
  resourceId: number;
  disabledReason?: string;
  getDataURL: () => string;
};

const modeTips: Record<CoverSaveMode, string> = {
  [CoverSaveMode.Prepend]: "resource.coverSave.prependTip",
  [CoverSaveMode.Replace]: "resource.coverSave.replaceTip",
};
const CoverSaveButton = (props: Props) => {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const { disabledReason, getDataURL, resourceId } = props;
  const resourceOptions = useResourceOptionsStore((state) => state.data);

  const { saveMode } = resourceOptions.coverOptions ?? {};
  const externalDisabled = !!disabledReason;

  return (
    <Tooltip
      content={
        <div className={"flex flex-col gap-2 p-2"}>
          <div>{t<string>("resource.coverSave.selectMode")}</div>
          {coverSaveModes.map((c) => {
            return (
              <div key={c.value} className={"flex items-center gap-2"}>
                <Button
                  color={saveMode == c.value ? "primary" : "default"}
                  size={"sm"}
                  onClick={() => {
                    BApi.options.patchResourceOptions({
                      ...resourceOptions,
                      coverOptions: {
                        ...resourceOptions.coverOptions,
                        saveMode: c.value,
                      },
                    });
                  }}
                >
                  {t<string>(c.label)}
                </Button>
                <div>{t<string>(modeTips[c.value])}</div>
              </div>
            );
          })}
        </div>
      }
    >
      <Button
        isDisabled={externalDisabled}
        size={"sm"}
        onClick={() => {
          if (saveMode != undefined) {
            BApi.resource
              .saveCover(resourceId, {
                base64String: getDataURL(),
                saveMode,
              })
              .then(() => {
                toast.success(t<string>("resource.coverSave.saved"));
              });
          }
        }}
      >
        {externalDisabled
          ? disabledReason
          : saveMode == undefined
            ? t<string>("resource.coverSave.selectModeFirst")
            : saveMode == CoverSaveMode.Prepend
              ? t<string>("resource.coverSave.prepend")
              : t<string>("resource.coverSave.replace")}
      </Button>
    </Tooltip>
  );
};

CoverSaveButton.displayName = "CoverSaveButton";

export default CoverSaveButton;
