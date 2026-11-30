import { Chart as ChartJS, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import { useMemo, useState } from "react";
import { Line } from "react-chartjs-2";
import { useTranslation } from "react-i18next";
import { MdSpeed } from "react-icons/md";

import {
  DOWNLOAD_CENTER_POLL_MS,
  DOWNLOAD_SPEED_WINDOW_MS,
  type DownloadSpeedSample,
} from "../downloadSpeedHistory";

import { Button, Modal } from "@/components/bakaui";
import { formatRate } from "@/pages/acquisition/components/throughput/model";

ChartJS.register(LinearScale, LineElement, PointElement, Tooltip);

type Props = { history: DownloadSpeedSample[] };

function taskColor(id: string) {
  // Hash the ID so colors remain stable as tasks enter and leave the window.
  let hash = 2166136261;

  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);

  return `hsl(${(hash >>> 0) % 360}, 65%, 48%)`;
}

function SpeedHistory({ history }: Props) {
  const { i18n, t } = useTranslation();
  const time = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { timeStyle: "medium" }),
    [i18n.language],
  );
  const { datasets, latest } = useMemo(() => {
    const names = new Map<string, string>();
    const samples = history.map(({ at, tasks }) => {
      if (!tasks) return { at, rates: null };
      const rates = new Map<string, number>();

      for (const { id, name, speed } of tasks) {
        names.set(id, name);
        rates.set(id, speed);
      }

      return { at, rates };
    });
    const nameCounts = new Map<string, number>();

    for (const name of names.values()) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);

    return {
      latest: samples[samples.length - 1],
      datasets: [...names].map(([id, name]) => {
        const color = taskColor(id);

        return {
          id,
          label: nameCounts.get(name)! > 1 ? `${id} · ${name}` : name,
          borderColor: color,
          backgroundColor: color,
          borderWidth: 2,
          pointRadius: 1.5,
          pointHoverRadius: 4,
          spanGaps: DOWNLOAD_CENTER_POLL_MS * 1.5,
          data: samples.map(({ at, rates }) => ({ x: at, y: rates ? (rates.get(id) ?? 0) : null })),
        };
      }),
    };
  }, [history]);

  if (!datasets.length) {
    return (
      <p className="py-6 text-center text-sm text-default-500">
        {t(latest?.rates ? "downloadCenter.speed.empty" : "downloadCenter.speed.unavailable")}
      </p>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4 pb-4">
      <div className="relative h-48 w-full min-w-0 sm:h-64">
        <Line
          aria-label={t("downloadCenter.speed.history")}
          data={{ datasets }}
          datasetIdKey="id"
          options={{
            animation: false,
            maintainAspectRatio: false,
            parsing: false,
            interaction: { mode: "nearest", intersect: false },
            scales: {
              x: {
                type: "linear",
                min: latest.at - DOWNLOAD_SPEED_WINDOW_MS,
                max: latest.at,
                grid: { display: false },
                ticks: {
                  maxTicksLimit: 5,
                  maxRotation: 0,
                  callback: (v) => time.format(Number(v)),
                },
              },
              y: {
                beginAtZero: true,
                grid: { color: "rgba(125, 130, 142, .18)" },
                ticks: { maxTicksLimit: 5, callback: (v) => formatRate(Number(v)) },
              },
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  title: ([item]) => (item?.parsed.x != null ? time.format(item.parsed.x) : ""),
                  label: (item) => `${item.dataset.label}  ${formatRate(item.parsed.y)}`,
                },
              },
            },
          }}
          role="img"
        />
      </div>
      <ul className="grid grid-cols-1 gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
        {datasets.map((series) => (
          <li key={series.id} className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden
              className="h-0.5 w-4 shrink-0"
              style={{ backgroundColor: series.borderColor }}
            />
            <span className="min-w-0 flex-1 truncate" title={series.label}>
              {series.label}
            </span>
            <span className="whitespace-nowrap tabular-nums">
              {formatRate(latest.rates ? (latest.rates.get(series.id) ?? 0) : null)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function DownloadSpeed({ history }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const latest = history[history.length - 1]?.tasks;
  const speed = formatRate(latest ? latest.reduce((total, task) => total + task.speed, 0) : null);

  return (
    <>
      <Button
        aria-haspopup="dialog"
        aria-label={`${t("downloadCenter.speed.total")} ${speed}`}
        className="gap-1.5 whitespace-nowrap tabular-nums"
        size="sm"
        title={t("downloadCenter.speed.total")}
        variant="flat"
        onPress={() => setOpen(true)}
      >
        <MdSpeed aria-hidden className="text-base" />
        {speed}
      </Button>
      {open && (
        <Modal
          visible
          footer={false}
          size="lg"
          title={t("downloadCenter.speed.history")}
          onClose={() => setOpen(false)}
        >
          <SpeedHistory history={history} />
        </Modal>
      )}
    </>
  );
}
