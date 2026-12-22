"use client";

import type { DateRangePickerProps } from "@heroui/react";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Table,
  TableHeader,
  TableBody,
  TableColumn,
  TableRow,
  Pagination,
  Select,
  SelectItem,
  DateRangePicker,
  TableCell,
} from "@heroui/react";

import { menuPopover } from "@/components/bakaui/menuSlots";
import { Button, Chip, Input } from "@/components/bakaui-next/base";
import { PageHeader } from "@/components/bakaui-next/workspace";
import BApi from "@/sdk/BApi";
import { LogLevel } from "@/sdk/constants";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { Modal } from "@/components/bakaui";
import FilePathValue from "@/components/FilePathValue";
import { usePageLoad } from "@/hooks/usePageLoad";

type LogDateRange = NonNullable<DateRangePickerProps["value"]> | null;

/**
 * The log the server recorded into its database.
 *
 * In the all-in-one this is this machine's log. In the desktop app showing a server it
 * manages every call on this page is forwarded, so it describes the machine holding that
 * library — which is the right answer for most questions and the wrong one for anything
 * about this computer itself.
 */
export default function ServerLog() {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<any[]>([]);
  const [form, setForm] = useState({
    pageIndex: 1,
    pageSize: 100,
    startDt: undefined as string | undefined,
    endDt: undefined as string | undefined,
    level: undefined as LogLevel | undefined,
    logger: undefined as string | undefined,
    event: undefined as string | undefined,
    message: undefined as string | undefined,
  });
  const [pageable, setPageable] = useState({
    pageIndex: 1,
    totalCount: 0,
  });
  const [dateRange, setDateRange] = useState<LogDateRange>(null);
  const [expandedMsg, setExpandedMsg] = useState<string | null>(null);
  const [logPath, setLogPath] = useState<string>();
  const { createPortal } = useBakabaseContext();

  useEffect(() => {
    BApi.app.getAppInfo().then((a) => setLogPath(a.data?.logPath ?? undefined));
  }, []);

  const initialLoad = usePageLoad(
    async (signal) => {
      const d = await BApi.log.searchLogs(form, { signal });

      if (d.code) return false;
      setLogs(d.data || []);
      setPageable({
        pageIndex: d.pageIndex,
        totalCount: d.totalCount,
      });
    },
    [
      form.pageIndex,
      form.pageSize,
      form.startDt,
      form.endDt,
      form.level,
      form.logger,
      form.event,
      form.message,
    ],
  );

  const patchForm = (patches: Partial<typeof form>) => {
    setPageable((prev) => ({ ...prev, pageIndex: 1 }));
    setForm((prev) => ({ ...prev, ...patches, pageIndex: 1 }));
  };

  const handleDateRangeChange = (range: LogDateRange) => {
    // The picker emits local calendar dates. Keep the server's existing UTC text format.
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    setDateRange(range);
    patchForm({
      startDt: range?.start
        ? range.start.toDate(timeZone).toISOString().slice(0, 19).replace("T", " ")
        : undefined,
      endDt: range?.end
        ? range.end.toDate(timeZone).toISOString().slice(0, 19).replace("T", " ")
        : undefined,
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader icon="settings" title={t("menu.log")} />
      {/* This page only lists what the app recorded into its database. The raw
          per-run log files hold more (startup, crashes, third-party output), so
          point at them rather than leaving the user to hunt for the directory. */}
      {logPath && (
        <div className="bk-page-surface px-3 py-2">
          <FilePathValue description={t<string>("log.tip.rawLogDirectory")} path={logPath} />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-[var(--bk-gap)]">
        <DateRangePicker
          className="min-w-0 flex-[2_1_18rem]"
          label={t<string>("log.filter.time")}
          labelPlacement="outside"
          value={dateRange}
          onChange={handleDateRangeChange}
        />
        <Select
          popoverProps={menuPopover()}
          className="min-w-0 flex-[1_1_8rem]"
          label={t<string>("log.filter.level")}
          labelPlacement="outside"
          placeholder={t<string>("log.filter.all")}
          selectedKeys={form.level !== undefined ? new Set([String(form.level)]) : new Set()}
          onSelectionChange={(keys) => {
            const key = Array.from(keys)[0];

            patchForm({ level: key ? Number(key) : undefined });
          }}
        >
          {Object.keys(LogLevel)
            .filter((k) => !isNaN(Number(k)))
            .map((k) => (
              <SelectItem key={k}>{LogLevel[Number(k)]}</SelectItem>
            ))}
        </Select>
        <Input
          className="flex-[1_1_7rem]"
          label={t<string>("log.filter.logger")}
          value={form.logger}
          onValueChange={(logger) => patchForm({ logger })}
        />
        <Input
          className="flex-[1_1_7rem]"
          label={t<string>("log.filter.event")}
          value={form.event}
          onValueChange={(event) => patchForm({ event })}
        />
        <Input
          className="flex-[2_1_10rem]"
          label={t<string>("log.filter.message")}
          value={form.message}
          onValueChange={(message) => patchForm({ message })}
        />
        <Button intent="danger" onPress={() => BApi.log.clearAllLog().then(() => setLogs([]))}>
          {t<string>("log.action.clearAll")}
        </Button>
      </div>
      <Table
        removeWrapper
        aria-label="logs"
        classNames={{
          base: "bk-page-surface min-w-0 overflow-x-auto",
          emptyWrapper: initialLoad ? "h-[50vh]" : undefined,
        }}
        selectionMode="none"
      >
        <TableHeader>
          <TableColumn>{t<string>("log.filter.time")}</TableColumn>
          <TableColumn>{t<string>("log.filter.level")}</TableColumn>
          <TableColumn>{t<string>("log.filter.logger")}</TableColumn>
          <TableColumn>{t<string>("log.filter.event")}</TableColumn>
          <TableColumn>{t<string>("log.filter.message")}</TableColumn>
        </TableHeader>
        <TableBody emptyContent={initialLoad} items={logs}>
          {(item) => (
            <TableRow key={item.id || item.dateTime + item.logger + item.event}>
              <TableCell>{item.dateTime ? item.dateTime.slice(5, 16) : "-"}</TableCell>
              <TableCell>
                <Chip
                  tone={
                    item.level === LogLevel.Error || item.level === LogLevel.Critical
                      ? "danger"
                      : item.level === LogLevel.Warning
                        ? "warning"
                        : "violet"
                  }
                >
                  {item.level === LogLevel.Information ? "Info" : LogLevel[item.level]}
                </Chip>
              </TableCell>
              <TableCell>{item.logger}</TableCell>
              <TableCell>{item.event}</TableCell>
              <TableCell className="max-w-[300px]">
                {item.message && item.message.length > 60 ? (
                  <div className="flex items-center gap-1">
                    <pre className="min-w-0 truncate">{item.message.slice(0, 60)}...</pre>
                    <Button
                      intent="ghost"
                      size="sm"
                      onPress={() =>
                        createPortal(Modal, {
                          size: "xl",
                          title: t("log.label.log"),
                          defaultVisible: true,
                          children: (
                            <pre className="whitespace-pre-wrap break-all">{item.message}</pre>
                          ),
                        })
                      }
                    >
                      {t<string>("log.action.expand")}
                    </Button>
                  </div>
                ) : (
                  <pre className="whitespace-pre-wrap break-all">{item.message}</pre>
                )}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <div className="flex justify-center">
        <Pagination
          page={pageable.pageIndex}
          total={pageable.totalCount}
          onChange={(page) => setForm((prev) => ({ ...prev, pageIndex: page }))}
        />
      </div>
      {expandedMsg && (
        <Modal title={t<string>("log.label.fullMessage")} onClose={() => setExpandedMsg(null)}>
          <pre className="whitespace-pre-wrap break-all">{expandedMsg}</pre>
        </Modal>
      )}
    </div>
  );
}
