import type { BakabaseServiceModelsViewResourceUsageViewModel } from "@/sdk/Api";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuActivity, LuCpu, LuEyeOff, LuHardDrive, LuMemoryStick } from "react-icons/lu";

import { formatUsageBytes, formatUsageUpdatedAt } from "./formatUsage";

import { Button, Modal, Popover } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import BApi from "@/sdk/BApi";
import { useUiOptionsStore } from "@/stores/options";

export default function ResourceUsage({ collapsed }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const enabled = useUiOptionsStore((s) => s.initialized && s.data.showResourceUsage !== false);
  const updateOptions = useUiOptionsStore((s) => s.update);
  const [usage, setUsage] = useState<BakabaseServiceModelsViewResourceUsageViewModel>();
  const [unavailable, setUnavailable] = useState(false);
  const [hiding, setHiding] = useState(false);
  const hidePending = useRef(false);

  const hide = async () => {
    if (hidePending.current) return;
    hidePending.current = true;
    setHiding(true);
    try {
      const response = await BApi.options.patchUiOptions({ showResourceUsage: false });

      if (response.code) return;
      updateOptions({ showResourceUsage: false });
      // Keep the notice outside the card, which disappears as soon as options update.
      createPortal(Modal, {
        defaultVisible: true,
        size: "sm",
        title: t("resourceUsage.hidden.title"),
        children: t("resourceUsage.hidden.description"),
        footer: {
          actions: ["ok"],
          okProps: { children: t("resourceUsage.hidden.dismiss") },
        },
      });
    } catch {
      // The API client reports errors; leave the card visible so the user can retry.
    } finally {
      hidePending.current = false;
      setHiding(false);
    }
  };

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;

    const refresh = async () => {
      if (disposed || document.hidden || pending) return;
      pending = true;
      controller = new AbortController();
      deadline = setTimeout(() => controller?.abort(), 10000);
      try {
        const response = await BApi.app.getResourceUsage({
          signal: controller.signal,
          showErrorToast: false,
        });

        if (disposed) return;
        if (response.code || !response.data) throw new Error("Resource usage unavailable");
        setUsage(response.data);
        setUnavailable(false);
      } catch {
        if (!disposed) setUnavailable(true);
      } finally {
        clearTimeout(deadline);
        pending = false;
        if (!disposed && !document.hidden) timer = setTimeout(() => void refresh(), 5000);
      }
    };
    const onVisibilityChange = () => {
      clearTimeout(timer);
      if (!document.hidden) void refresh();
    };

    void refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      controller?.abort();
      clearTimeout(deadline);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled]);

  if (!enabled) return null;

  const directoryStatus = usage?.dataDirectoryUnavailable
    ? t("resourceUsage.directoryUnavailable")
    : usage?.dataDirectoryPartial
      ? t("resourceUsage.directoryPartial")
      : usage?.dataDirectoryScanning
        ? t("resourceUsage.calculating")
        : t("resourceUsage.directoryHint");
  const metrics = [
    {
      label: "CPU",
      Icon: LuCpu,
      value: unavailable || usage?.cpuPercent == null ? "—" : `${usage.cpuPercent.toFixed(1)}%`,
      hint: t("resourceUsage.cpuHint"),
    },
    {
      label: t("resourceUsage.memory"),
      Icon: LuMemoryStick,
      value: unavailable ? "—" : formatUsageBytes(usage?.memoryBytes),
      hint: t("resourceUsage.memoryHint"),
    },
    {
      label: t("resourceUsage.data"),
      Icon: LuHardDrive,
      value: unavailable ? "—" : formatUsageBytes(usage?.dataDirectoryBytes),
      hint: `${directoryStatus}${usage?.dataDirectoryUpdatedAt ? ` · ${formatUsageUpdatedAt(usage.dataDirectoryUpdatedAt)}` : ""}`,
    },
  ];
  const title = unavailable ? t("resourceUsage.unavailable") : t("resourceUsage.title");

  return (
    <section aria-label={t("resourceUsage.title")} className="shrink-0">
      <Popover
        placement={collapsed ? "right-end" : "top"}
        trigger={
          <Button
            aria-label={title}
            className={
              collapsed
                ? "mx-auto flex h-8 w-8 min-w-8 text-default-600"
                : "flex h-7 w-full min-w-0 justify-between gap-1 px-1 text-[10px] font-normal tabular-nums text-default-600"
            }
            isIconOnly={collapsed}
            size="sm"
            title={title}
            variant="light"
          >
            {collapsed ? (
              <LuActivity aria-hidden size={16} />
            ) : unavailable ? (
              <>
                <LuActivity aria-hidden size={13} />
                <span className="mr-auto">{title}</span>
              </>
            ) : (
              metrics.map(({ label, value, Icon }) => (
                <span key={label} className="inline-flex min-w-0 items-center gap-1">
                  <Icon aria-hidden className="shrink-0" size={13} />
                  <span className="truncate">{value}</span>
                </span>
              ))
            )}
          </Button>
        }
      >
        <div className="w-60 max-w-full space-y-2 p-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{title}</span>
            <Button
              isIconOnly
              aria-label={t("resourceUsage.hide.label")}
              className="h-6 w-6 min-w-6"
              isDisabled={hiding}
              isLoading={hiding}
              size="sm"
              title={t("resourceUsage.hide.label")}
              variant="light"
              onPress={() => void hide()}
            >
              <LuEyeOff aria-hidden size={14} />
            </Button>
          </div>
          {metrics.map(({ label, value, hint, Icon }) => (
            <div key={label}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5">
                  <Icon aria-hidden size={13} />
                  {label}
                </span>
                <span className="tabular-nums">{value}</span>
              </div>
              <div className="mt-0.5 text-default-500">{hint}</div>
            </div>
          ))}
        </div>
      </Popover>
    </section>
  );
}
