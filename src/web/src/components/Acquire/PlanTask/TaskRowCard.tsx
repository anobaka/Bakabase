import type { ReactNode } from "react";
import type { AcquisitionStage } from "../taskStage";

import { Chip } from "@/components/bakaui";
import { AcquisitionStatus } from "@/sdk/constants";

interface Props {
  id: number;
  title: string;
  status: number;
  stage?: AcquisitionStage;
  statusLabel: string;
  ownerMark?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export default function TaskRowCard({
  id,
  title,
  status,
  stage,
  statusLabel,
  ownerMark,
  badges,
  actions,
  children,
}: Props) {
  return (
    <article className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-default-200 p-3">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {ownerMark}
          <Chip
            size="sm"
            variant="flat"
            color={
              stage === "completed"
                ? "success"
                : status === AcquisitionStatus.Failed
                  ? "danger"
                  : stage === "attention"
                    ? "secondary"
                    : stage === "running"
                      ? "primary"
                      : "default"
            }
          >
            {statusLabel}
          </Chip>
          <span className="break-words font-medium">{title}</span>
          <span className="text-xs text-default-400">#{id}</span>
          {badges}
        </div>
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </article>
  );
}
