import type { ReactNode } from "react";
import type { IProperty } from "@/components/Property/models";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import DataCardTypeEditor from "../components/DataCardTypeEditor";
import DisplayTemplateDesigner from "../components/DisplayTemplateDesigner";
import CreateInitialDataModal from "../components/CreateInitialDataModal";

const api = vi.hoisted(() => ({
  dataCardType: {
    updateDataCardType: vi.fn(),
    updateDataCardTypeDisplayTemplate: vi.fn(),
    getDataCardType: vi.fn(),
  },
  customProperty: { getAllCustomProperties: vi.fn() },
  dataCard: { previewInitialDataCards: vi.fn(), createInitialDataCards: vi.fn() },
}));

vi.mock("@/sdk/BApi", () => ({ default: api }));
vi.mock("@/features/management/resourceContext", () => ({ useResourceApi: () => api }));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn() }),
}));
vi.mock("@/components/PropertySelector", () => ({ default: () => null }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn() } }));
vi.mock("@/components/bakaui", async () => ({
  Textarea: (await import("@heroui/react")).Textarea,
  Modal: ({
    children,
    okProps,
    onOk,
  }: {
    children: ReactNode;
    okProps?: { isDisabled?: boolean };
    onOk: () => void;
  }) => (
    <>
      {children}
      <button disabled={okProps?.isDisabled} onClick={onOk}>
        Save
      </button>
    </>
  ),
}));

const allProperties: IProperty[] = ["Genre", "Year"].map((name, i) => ({
  id: i + 1,
  name,
  pool: 4,
  type: 1,
  dbValueType: 1,
  bizValueType: 1,
  order: i,
  typeName: "Single-line text",
  poolName: "Custom",
}));
const cardType = {
  id: 11,
  name: "Films",
  propertyIds: [1, 2],
  identityPropertyIds: [1, 2],
  matchRules: { matchProperties: [1, 2], matchMode: 1, allowCreate: true, allowUpdate: true },
};
const save = () => screen.getByRole("button", { name: "Save" });

beforeEach(() => {
  vi.clearAllMocks();
  api.customProperty.getAllCustomProperties.mockResolvedValue({ data: allProperties });
  api.dataCard.createInitialDataCards.mockResolvedValue({ data: 5 });
  api.dataCardType.getDataCardType.mockResolvedValue({ data: cardType });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Data card dialogs", () => {
  it("keeps only identity fields in matching rules and respects both write options", async () => {
    render(<DataCardTypeEditor allProperties={allProperties} cardType={cardType} />);
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Year" })[0]);
    expect(screen.getAllByRole("checkbox", { name: "Year" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: "dataCard.matchRules.matchMode.all" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "dataCard.matchRules.allowUpdate" }));
    fireEvent.click(save());
    expect(api.dataCardType.updateDataCardType).toHaveBeenCalledWith(
      11,
      expect.objectContaining({
        identityPropertyIds: [1],
        matchRules: {
          autoBindEnabled: true,
          matchProperties: [1],
          matchMode: 2,
          allowCreate: true,
          allowUpdate: false,
        },
      }),
    );
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Genre" })[0]);
    expect(save()).toBeDisabled();
  });

  it("uses the latest preview for the selected resource and nullable-field options", async () => {
    api.dataCard.previewInitialDataCards.mockResolvedValue({
      data: { toCreate: 0, alreadyExists: 3 },
    });
    render(<CreateInitialDataModal typeId={11} typeName="Films" />);
    await screen.findByText("dataCard.action.createInitialData.preview.nothingToCreate");
    expect(save()).toBeDisabled();
    api.dataCard.previewInitialDataCards.mockResolvedValue({ data: { toCreate: 5 } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Year" }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "dataCard.action.createInitialData.onlyFromResources" }),
    );
    await waitFor(() => expect(save()).toBeEnabled());
    expect(
      screen.getByText("dataCard.action.createInitialData.onlyFromResources.warning"),
    ).toBeVisible();
    fireEvent.click(save());
    expect(api.dataCard.createInitialDataCards).toHaveBeenCalledWith(11, {
      onlyFromResources: false,
      allowNullPropertyIds: [2],
    });
  });

  it("preserves hidden-field flags through narrow-grid movement, a rejected overlap and resizing", () => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    const first = { propertyId: 1, x: 0, y: 0, w: 2, h: 1, hideLabel: true, hideEmpty: true };
    const { container } = render(
      <DisplayTemplateDesigner
        allProperties={allProperties}
        cardTypeId={11}
        displayTemplate={{
          cols: 12,
          rows: 4,
          layout: [first, { propertyId: 2, x: 0, y: 1, w: 3, h: 1 }],
        }}
        propertyIds={[1, 2]}
      />,
    );
    const grid = container.querySelector<HTMLElement>(".bk-card-grid")!;

    grid.setPointerCapture = vi.fn();
    grid.getBoundingClientRect = () => new DOMRect(0, 0, 240, 200);
    const cell = within(grid).getByRole("button", { name: "Genre" });
    const drag = (handle: Element, from: number[], to: number[]) => {
      fireEvent.pointerDown(handle, { clientX: from[0], clientY: from[1] });
      fireEvent.pointerMove(grid, { clientX: to[0], clientY: to[1] });
      fireEvent.pointerUp(grid);
    };

    drag(cell, [10, 22], [90, 22]);
    drag(cell, [90, 22], [10, 75]);
    drag(grid.querySelector(".bk-card-resize")!, [117, 41], [139, 76]);
    fireEvent.click(save());
    expect(api.dataCardType.updateDataCardTypeDisplayTemplate).toHaveBeenCalledWith(
      11,
      expect.objectContaining({
        cols: 12,
        rows: 4,
        layout: expect.arrayContaining([{ ...first, x: 4, w: 3, h: 2 }]),
      }),
    );
  });
});
