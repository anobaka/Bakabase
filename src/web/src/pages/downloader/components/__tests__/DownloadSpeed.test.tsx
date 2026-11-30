import type { ReactNode } from "react";
import type { ChartData } from "chart.js";
import type { DownloadSpeedSample } from "../../downloadSpeedHistory";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import DownloadSpeed from "../DownloadSpeed";

vi.mock("@/components/bakaui", () => ({
  Button: ({
    children,
    onPress,
    "aria-label": label,
  }: {
    children: ReactNode;
    onPress: () => void;
    "aria-label": string;
  }) => (
    <button aria-label={label} onClick={onPress}>
      {children}
    </button>
  ),
  Modal: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}));
type SpeedData = ChartData<"line", { x: number; y: number | null }[]>;
vi.mock("react-chartjs-2", () => ({
  Line: ({ data }: { data: SpeedData }) => <pre data-testid="chart">{JSON.stringify(data)}</pre>,
}));

describe("download speed history", () => {
  it("updates the open chart by task ID and distinguishes idle transfers from missing observations", () => {
    const a = { id: "http:1", name: "archive", speed: 1024 };
    const b = { id: "bt:2", name: "archive", speed: 512 };
    const history: DownloadSpeedSample[] = [
      { at: 3000, tasks: [a] },
      { at: 6000, tasks: null },
      { at: 9000, tasks: [a, b] },
    ];
    const { rerender } = render(<DownloadSpeed history={history} />);
    const total = screen.getByRole("button", { name: /1.5 KiB\/s/ });

    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(total);
    const datasets = () =>
      (JSON.parse(screen.getByTestId("chart").textContent!) as SpeedData).datasets;

    expect(datasets().map((s) => s.label)).toEqual(["http:1 · archive", "bt:2 · archive"]);
    expect(datasets().map((s) => s.data.map((p) => p.y))).toEqual([
      [1024, null, 1024],
      [0, null, 512],
    ]);
    rerender(<DownloadSpeed history={[...history, { at: 12000, tasks: [] }]} />);
    expect(total).toHaveTextContent("0 B/s");
    expect(datasets().every((s) => s.data[3].y === 0)).toBe(true);
    rerender(<DownloadSpeed history={[...history, { at: 15000, tasks: null }]} />);
    expect(total).toHaveTextContent("—");
    expect(datasets().every((s) => s.data[3].y === null)).toBe(true);
  });

  it("waits for a successful sample before reporting an idle speed", () => {
    const { rerender } = render(<DownloadSpeed history={[]} />);
    const total = screen.getByRole("button");

    expect(total).toHaveTextContent("—");
    fireEvent.click(total);
    expect(screen.getByText("downloadCenter.speed.unavailable")).toBeVisible();
    rerender(<DownloadSpeed history={[{ at: 3000, tasks: [] }]} />);
    expect(total).toHaveTextContent("0 B/s");
    expect(screen.getByText("downloadCenter.speed.empty")).toBeVisible();
    expect(screen.queryByTestId("chart")).toBeNull();
  });
});
