import type { ManagementSource } from "@/features/management/api";
import type { AcquisitionTaskVm } from "..";

import { useTranslation } from "react-i18next";

import { Chip } from "@/components/bakaui";
import DeviceDot from "@/features/management/DeviceDot";
import { parseServerTime } from "@/core/serverTime";
import {
  AcquisitionStatus,
  AcquisitionStatusLabel,
  AcquisitionWaitReasonLabel,
} from "@/sdk/constants";

export type SyncedTask = Pick<
  AcquisitionTaskVm,
  "id" | "title" | "status" | "waitReason" | "createdAt" | "updatedAt" | "completedAt"
>;

export default function SyncedTasks({
  tasks,
  owner,
}: {
  tasks: SyncedTask[];
  owner: ManagementSource;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "cn" ? "zh-CN" : i18n.language;
  const times = [
    ["createdAt", "acquisition.timing.created"],
    ["updatedAt", "acquisition.synced.updated"],
    ["completedAt", "acquisition.synced.finished"],
  ] as const;

  return (
    <ul className="flex flex-col gap-2">
      {tasks.map((task) => {
        const status = AcquisitionStatusLabel[task.status];
        const reason =
          task.status === AcquisitionStatus.Waiting && task.waitReason != null
            ? AcquisitionWaitReasonLabel[task.waitReason]
            : undefined;

        return (
          <li
            key={task.id}
            className="flex flex-col gap-2 rounded-lg border border-default-200 p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <DeviceDot isSource name={owner.name} serverId={owner.serverId} />
              <h2 className="min-w-0 break-words font-medium">
                {task.title?.trim() || `#${task.id}`}
              </h2>
              <Chip size="sm" variant="flat">
                {t(status ? `status.${status.toLowerCase()}` : "common.state.unknown")}
              </Chip>
            </div>
            {reason && <p className="text-sm">{t(`workflow.waitReason.${reason}`)}</p>}
            <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-default-500">
              {times.map(([field, label]) => {
                const time = parseServerTime(task[field]);

                return (
                  time && (
                    <div key={field} className="flex gap-x-2">
                      <dt>{t(label)}</dt>
                      <dd>
                        <time dateTime={time.toISOString()}>{time.toLocaleString(locale)}</time>
                      </dd>
                    </div>
                  )
                );
              })}
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
