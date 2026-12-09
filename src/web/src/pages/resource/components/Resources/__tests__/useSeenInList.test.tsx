import { useEffect, useRef, useState } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useSeenInList } from "../useSeenInList";
import type { Resource } from "@/core/models/Resource";
import type { ManagementSource } from "@/features/management/api";

const mark = vi.hoisted(() => vi.fn());
vi.mock("@/features/management/resourceApi", () => ({
  createResourceApi: (owner?: ManagementSource) => ({
    resource: {
      markResourcesSeenInList: (ids: number[], query: { listSessionId?: string }) =>
        mark(owner?.serverId, ids, query.listSessionId),
    },
  }),
}));

let observer: TestObserver;
class TestObserver {
  nodes = new Set<Element>();
  constructor(private callback: IntersectionObserverCallback) {
    observer = this;
  }
  observe = (node: Element) => this.nodes.add(node);
  unobserve = (node: Element) => this.nodes.delete(node);
  disconnect = () => this.nodes.clear();
  deliver(sizes: Record<string, number>) {
    this.callback(
      [...this.nodes].map(
        (node) =>
          ({
            target: node,
            isIntersecting: true,
            intersectionRect: { width: 40, height: sizes[node.getAttribute("data-testid")!] ?? 0 },
          }) as IntersectionObserverEntry,
      ),
      this as unknown as IntersectionObserver,
    );
  }
}

const owner = { serverId: "nas", libraryEpoch: "1", available: true } as ManagementSource;
function Card({ row, observe }: { row: Resource; observe: ReturnType<typeof useSeenInList> }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () => (!row.seenInList && ref.current ? observe(ref.current, row) : undefined),
    [row, observe],
  );
  return (
    <div ref={ref} data-testid={`${row.owner?.serverId ?? "local"}-${row.id}`}>
      {String(!!row.seenInList)}
    </div>
  );
}
function Grid({ active }: { active: boolean }) {
  const [rows, setRows] = useState([
    { id: 1 },
    { id: 2 },
    { id: 3 },
    { id: 1, owner },
  ] as Resource[]);
  const observe = useSeenInList(active, setRows, "current-search");
  return (
    <>
      {rows.map((row) => (
        <Card key={`${row.owner?.serverId}-${row.id}`} row={row} observe={observe} />
      ))}
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  mark.mockReset();
});

it("marks visible cards once per owner, ignoring overscan, hidden tabs and duplicate pending observations", async () => {
  vi.stubGlobal("IntersectionObserver", TestObserver);
  let hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  const release: (() => void)[] = [];
  mark.mockImplementation(() => new Promise((resolve) => release.push(() => resolve({ code: 0 }))));
  const view = render(<Grid active />);
  const intersections = { "local-1": 20, "local-2": 1, "nas-1": 40 };
  act(() => {
    observer.deliver(intersections);
    observer.deliver(intersections);
  });
  expect(mark.mock.calls).toEqual([
    [undefined, [1, 2], "current-search"],
    ["nas", [1], "current-search"],
  ]);
  await act(async () => release.forEach((resolve) => resolve()));
  expect(screen.getByTestId("local-1").textContent).toBe("true");
  expect(screen.getByTestId("nas-1").textContent).toBe("true");
  expect(screen.getByTestId("local-3").textContent).toBe("false");

  hidden = true;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    observer.deliver({ "local-3": 20 });
  });
  view.rerender(<Grid active={false} />);
  hidden = false;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    observer.deliver({ "local-3": 20 });
  });
  expect(mark).toHaveBeenCalledTimes(2);
  view.rerender(<Grid active />);
  act(() => observer.deliver({ "local-3": 20 }));
  await waitFor(() => expect(mark).toHaveBeenLastCalledWith(undefined, [3], "current-search"));
});
