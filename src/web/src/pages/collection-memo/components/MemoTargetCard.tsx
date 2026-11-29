import { useTranslation } from "react-i18next";
import { AiOutlineDelete, AiOutlineEdit, AiOutlinePlus } from "react-icons/ai";

import type { ManagementSource } from "@/features/management/api";
import DeviceDot from "@/features/management/DeviceDot";
import { Button, Card, CardBody } from "@/components/bakaui";
import ExternalLink from "@/components/ExternalLink";
import Timeline from "./Timeline";
import {
  getCollectionMemoRangeUrl,
  getTimestampTicks,
  resolveCollectionMemoRangeStart,
  type CollectionMemoCoverageResize,
  type CollectionMemoTarget,
  type CollectionMemoRange,
  type TimelineDomain,
} from "../helpers";

interface Actions {
  editRange: (target: CollectionMemoTarget, range?: CollectionMemoRange) => void;
  editTarget: (target: CollectionMemoTarget) => void;
  remove: (target: CollectionMemoTarget, range?: CollectionMemoRange) => void;
  fillGap: (id: number, range: { startAt: string; endAt: string }) => Promise<void>;
  resizeCoverage: (id: number, resize: CollectionMemoCoverageResize) => Promise<void>;
}
export default function MemoTargetCard({
  target,
  settings,
  domain,
  formatDate,
  actions,
  busy,
  owner,
}: {
  target: CollectionMemoTarget;
  settings?: { startAt?: string; reverse: boolean };
  domain: TimelineDomain;
  formatDate: (value: number | string) => string;
  actions?: Actions;
  busy?: boolean;
  owner?: ManagementSource;
}) {
  const { t } = useTranslation();
  return (
    <Card shadow="sm">
      <CardBody className="flex flex-col gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {owner && <DeviceDot isSource name={owner.name} serverId={owner.serverId} />}
          <h2 className="min-w-0 flex-1 break-words text-sm font-medium">{target.name}</h2>
          {actions && (
            <>
              <Button
                className="h-7 min-h-7"
                isDisabled={!settings || busy}
                size="sm"
                startContent={<AiOutlinePlus />}
                variant="flat"
                onPress={() => actions.editRange(target)}
              >
                {t<string>("collectionMemo.action.addRange")}
              </Button>
              <Button
                isIconOnly
                aria-label={t<string>("collectionMemo.action.editTarget")}
                className="h-7 min-h-7 w-7 min-w-7"
                size="sm"
                variant="light"
                onPress={() => actions.editTarget(target)}
              >
                <AiOutlineEdit />
              </Button>
              <Button
                isIconOnly
                aria-label={t<string>("collectionMemo.action.deleteTarget")}
                className="h-7 min-h-7 w-7 min-w-7"
                color="danger"
                size="sm"
                variant="light"
                onPress={() => actions.remove(target)}
              >
                <AiOutlineDelete />
              </Button>
            </>
          )}
        </div>
        <Timeline
          domain={domain}
          formatDate={formatDate}
          isSaving={busy}
          reverse={settings?.reverse}
          target={target}
          onFillGap={actions && ((range) => actions.fillGap(target.id, range))}
          onResizeCoverage={actions && ((resize) => actions.resizeCoverage(target.id, resize))}
        />
        {target.ranges.length === 0 ? (
          <p className="text-sm text-default-500">{t<string>("collectionMemo.range.empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-default-100">
            {[...target.ranges]
              .sort((a, b) => {
                const first = getTimestampTicks(
                  resolveCollectionMemoRangeStart(a, settings?.startAt) ?? "",
                );
                const second = getTimestampTicks(
                  resolveCollectionMemoRangeStart(b, settings?.startAt) ?? "",
                );

                return first === undefined || second === undefined || first === second
                  ? a.id - b.id
                  : first < second
                    ? -1
                    : 1;
              })
              .map((range) => {
                const startAt = resolveCollectionMemoRangeStart(range, settings?.startAt);
                const url = getCollectionMemoRangeUrl(range.url);
                const isPoint =
                  startAt && getTimestampTicks(startAt) === getTimestampTicks(range.endAt);
                const dates = (
                  <>
                    {range.startAt === null ? (
                      <span>{t<string>("collectionMemo.range.inherited")}</span>
                    ) : (
                      startAt && <time dateTime={startAt}>{formatDate(startAt)}</time>
                    )}
                    {range.startAt !== null && isPoint ? (
                      <span className="ml-2 text-xs text-default-500">
                        {t<string>("collectionMemo.range.point")}
                      </span>
                    ) : (
                      <>
                        <span className="px-1">~</span>
                        <time dateTime={range.endAt}>{formatDate(range.endAt)}</time>
                        {isPoint && (
                          <span className="ml-2 text-default-500">
                            {t<string>("collectionMemo.range.point")}
                          </span>
                        )}
                      </>
                    )}
                  </>
                );

                return (
                  <li key={range.id} className="flex flex-wrap items-center gap-1 py-0.5 text-xs">
                    <div className="min-w-0 flex-1">
                      {url ? (
                        <ExternalLink
                          className="inline-flex max-w-full flex-wrap text-xs"
                          href={url}
                        >
                          {dates}
                        </ExternalLink>
                      ) : (
                        dates
                      )}
                      {range.note && (
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-default-500">
                          {range.note}
                        </p>
                      )}
                    </div>
                    {actions && (
                      <>
                        <Button
                          isIconOnly
                          aria-label={t<string>("collectionMemo.action.editRange")}
                          className="h-7 min-h-7 w-7 min-w-7"
                          isDisabled={!settings || busy}
                          size="sm"
                          variant="light"
                          onPress={() => actions.editRange(target, range)}
                        >
                          <AiOutlineEdit />
                        </Button>
                        <Button
                          isIconOnly
                          aria-label={t<string>("collectionMemo.action.deleteRange")}
                          className="h-7 min-h-7 w-7 min-w-7"
                          color="danger"
                          size="sm"
                          variant="light"
                          onPress={() => actions.remove(target, range)}
                        >
                          <AiOutlineDelete />
                        </Button>
                      </>
                    )}
                  </li>
                );
              })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
