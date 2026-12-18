"use client";

import { useTranslation } from "react-i18next";

import { TopicHeadline, TopicCallout } from "../../components/TopicBlocks";

import { multiDeviceConcepts } from "./concepts";
import { mdk } from "./devices";
import PlayHereDiagram from "./PlayHereDiagram";

/**
 * What each remote-access setting lets other devices do. Row labels are the Devices
 * page's own status names, so the table reads the way the page does.
 */
const remoteAccessModes = [
  { id: "off", unpaired: "none", paired: "none" },
  { id: "paired", unpaired: "none", paired: "full" },
  { id: "open", unpaired: "browse", paired: "full" },
  { id: "unrestricted", unpaired: "full", paired: "full" },
] as const;

const valueTone: Record<string, string> = {
  none: "text-[var(--bk-muted)]",
  browse: "text-default-700",
  full: "font-medium text-[var(--bk-warning)]",
};

const RemoteAccessModes = () => {
  const { t } = useTranslation();
  const base = mdk("concept.remoteAccess.table");

  return (
    <div className="@container overflow-hidden rounded-lg border border-[var(--bk-line)]">
      <table
        aria-label={t(mdk("concept.remoteAccess.name"))}
        className="w-full text-left text-sm @max-[26rem]:block"
        data-testid="remote-access-modes"
      >
        <thead className="bg-[var(--bk-raised)] @max-[26rem]:sr-only">
          <tr>
            {["mode", "unpaired", "paired"].map((column) => (
              <th key={column} className="p-2.5 font-medium" scope="col">
                {t(`${base}.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="@max-[26rem]:block">
          {remoteAccessModes.map((mode) => (
            <tr
              key={mode.id}
              className="border-t border-[var(--bk-line)] @max-[26rem]:block @max-[26rem]:first:border-0"
            >
              <th
                className="px-3 py-2 font-semibold text-[var(--bk-ink)] @max-[26rem]:block @max-[26rem]:bg-[var(--bk-raised)]"
                scope="row"
              >
                {t(`federation.management.status.${mode.id}`)}
              </th>
              {[mode.unpaired, mode.paired].map((value, index) => (
                <td
                  key={index}
                  className={`px-3 py-2 @max-[26rem]:flex @max-[26rem]:items-center @max-[26rem]:justify-between @max-[26rem]:gap-2 ${valueTone[value]}`}
                >
                  <span aria-hidden className="hidden text-[var(--bk-text)] @max-[26rem]:inline">
                    {t(`${base}.${index === 0 ? "unpaired" : "paired"}`)}
                  </span>
                  {t(`${base}.value.${value}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const MultiDeviceConceptDetail = ({ conceptId }: { conceptId: string }) => {
  const { t } = useTranslation();
  const concept = multiDeviceConcepts.find((item) => item.id === conceptId);

  if (!concept) return null;

  const base = mdk(`concept.${concept.id}`);

  return (
    <div className="flex flex-col gap-3">
      <TopicHeadline introKey={`${base}.short`} titleKey={concept.labelKey} />
      <p className="whitespace-pre-line text-[var(--bk-text)] leading-relaxed">
        {t(`${base}.long`)}
      </p>
      {concept.id === "pathMapping" && <PlayHereDiagram />}
      {concept.id === "remoteAccess" && <RemoteAccessModes />}
      <TopicCallout
        textKey={`${base}.example`}
        tone={concept.id === "remoteAccess" ? "warning" : "primary"}
      />
    </div>
  );
};

MultiDeviceConceptDetail.displayName = "MultiDeviceConceptDetail";

export default MultiDeviceConceptDetail;
