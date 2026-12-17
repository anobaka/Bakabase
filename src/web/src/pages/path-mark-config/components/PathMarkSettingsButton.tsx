import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineSetting } from "react-icons/ai";

import { libraryDialog } from "../libraryDialog";

import { Button, Modal, Checkbox, toast } from "@/components/bakaui";
import { HelpCenterButton } from "@/components/HelpCenter";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useResourceOptionsStore } from "@/stores/options";
import BApi from "@/sdk/BApi";

interface PathMarkSettingsButtonProps {
  librarySetup?: boolean;
  buttonVariant?: "light" | "solid" | "bordered" | "flat";
  buttonSize?: "sm" | "md";
  className?: string;
}

const PathMarkSettingsButton = ({
  librarySetup,
  buttonVariant = "light",
  buttonSize = "sm",
  className,
}: PathMarkSettingsButtonProps) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const resourceOptionsStore = useResourceOptionsStore((state) => state);

  const [visible, setVisible] = useState(false);

  // Get sync immediately option from resource options
  const syncMarksImmediately =
    resourceOptionsStore.data?.synchronizationOptions?.syncMarksImmediately ?? false;

  // Get keep resources on path change option
  const keepResourcesOnPathChange = resourceOptionsStore.data?.keepResourcesOnPathChange ?? false;

  // Toggle sync immediately option
  const handleToggleSyncImmediately = useCallback(
    async (checked: boolean) => {
      // Show confirmation dialog when enabling
      if (checked) {
        const confirmed = await new Promise<boolean>((resolve) => {
          const modal = createPortal(Modal, {
            defaultVisible: true,
            title: t("pathMarkConfig.modal.enableSyncImmediatelyTitle"),
            children: (
              <div className="flex flex-col gap-2">
                <p>{t("pathMarkConfig.tip.syncImmediately")}</p>
                <p className="text-warning">{t("pathMarkConfig.warning.syncDataNote")}</p>
              </div>
            ),
            footer: {
              actions: ["cancel", "ok"],
              okProps: {
                children: t("pathMarkConfig.action.enable"),
              },
            },
            onOk: () => {
              resolve(true);
              modal.destroy();
            },
            onDestroyed: () => {
              resolve(false);
            },
          });
        });

        if (!confirmed) {
          return;
        }
      }

      try {
        await BApi.options.patchResourceOptions({
          synchronizationOptions: {
            ...resourceOptionsStore.data?.synchronizationOptions,
            syncMarksImmediately: checked,
          },
        });
      } catch (error) {
        console.error("Failed to update sync option", error);
        toast.danger(t("pathMarkConfig.error.updateOption"));
      }
    },
    [createPortal, resourceOptionsStore.data?.synchronizationOptions, t],
  );

  // Toggle keep resources on path change option
  const handleToggleKeepResourcesOnPathChange = useCallback(
    async (checked: boolean) => {
      try {
        await BApi.options.patchResourceOptions({
          keepResourcesOnPathChange: checked,
        });
      } catch (error) {
        console.error("Failed to update option", error);
        toast.danger(t("pathMarkConfig.error.updateOption"));
      }
    },
    [t],
  );

  return (
    <>
      <Button
        isIconOnly
        aria-label={t<string>("pathMarkConfig.modal.settingsTitle")}
        className={className}
        size={buttonSize}
        title={t<string>("pathMarkConfig.modal.settingsTitle")}
        variant={buttonVariant}
        onPress={() => setVisible(true)}
      >
        <AiOutlineSetting className="text-xl" />
      </Button>

      {visible && (
        <Modal
          {...(librarySetup && libraryDialog)}
          footer={false}
          size="md"
          title={
            <div className="flex items-center gap-1">
              <span>{t("pathMarkConfig.modal.settingsTitle")}</span>
              <HelpCenterButton concept="sync" topic="pathMark" />
            </div>
          }
          visible={visible}
          onClose={() => setVisible(false)}
        >
          <div className="flex flex-col gap-4 py-2">
            <Checkbox
              isSelected={syncMarksImmediately}
              size="sm"
              onValueChange={handleToggleSyncImmediately}
            >
              <div className="flex flex-col">
                <span>{t("pathMarkConfig.label.syncImmediately")}</span>
                <span className="text-xs text-default-500">
                  {t("pathMarkConfig.tip.syncImmediately")}
                </span>
              </div>
            </Checkbox>

            <Checkbox
              isSelected={keepResourcesOnPathChange}
              size="sm"
              onValueChange={handleToggleKeepResourcesOnPathChange}
            >
              <div className="flex flex-col">
                <span>{t("pathMarkConfig.label.keepResourcesOnPathChange")}</span>
                <span className="text-xs text-default-500">
                  {t("pathMarkConfig.tip.keepResourcesOnPathChange")}
                </span>
              </div>
            </Checkbox>
          </div>
        </Modal>
      )}
    </>
  );
};

PathMarkSettingsButton.displayName = "PathMarkSettingsButton";

export default PathMarkSettingsButton;
