import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ResourceReview from "../components/ResourceReview";

const api = vi.hoisted(() => ({
  getFilesMissingResources: vi.fn(),
  getFilesMissingResourceIds: vi.fn(),
  removeFilesMissingResourceRecords: vi.fn(),
  getPathMarkResources: vi.fn(),
}));

vi.mock("@/sdk/BApi", () => ({ default: { resource: api, pathMark: api } }));
vi.mock("@/components/HelpCenter", () => ({ HelpCenterButton: () => null }));
vi.mock("@/components/Resource/components/DetailModal", () => ({ default: () => null }));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn() }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, values?: { count?: number }) =>
      values?.count == null ? k : k + " " + values.count,
  }),
}));
vi.mock("@/components/bakaui", () => ({
  Button: ({ children, onPress, isDisabled, isLoading }: any) => (
    <button disabled={isDisabled || isLoading} onClick={onPress}>
      {children}
    </button>
  ),
  Chip: ({ children }: any) => <span>{children}</span>,
  Spinner: () => <span>…</span>,
  Checkbox: (props: any) => (
    <input
      aria-label={props["aria-label"]}
      checked={props.isSelected}
      disabled={props.isDisabled}
      type="checkbox"
      onChange={(e) => props.onValueChange(e.target.checked)}
    />
  ),
}));

describe("local resource review", () => {
  beforeEach(() => vi.resetAllMocks());
  it("confirms the across-page selection and sends only the chosen IDs to metadata cleanup", async () => {
    api.getFilesMissingResources.mockResolvedValue({
      data: [{ id: 7, displayName: "Film", path: "/Films/F" }],
      totalCount: 51,
    });
    api.getFilesMissingResourceIds.mockResolvedValue({ data: [7, 9] });
    api.removeFilesMissingResourceRecords.mockResolvedValue({ data: 1 });
    render(
      <MemoryRouter>
        <ResourceReview />
      </MemoryRouter>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "resource.search.selectAllFiltered 51" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "resource.review.remove 2" }));
    expect(api.removeFilesMissingResourceRecords).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "resource.review.confirmRemove" }));
    await waitFor(() => expect(api.removeFilesMissingResourceRecords).toHaveBeenCalledWith([7, 9]));
    expect(await screen.findByRole("status")).toHaveTextContent("resource.review.removed 1");
  });
  it("shows exact rule results, including a distinct zero state, without maintenance actions", async () => {
    api.getPathMarkResources.mockResolvedValue({ data: [], totalCount: 0 });
    render(
      <MemoryRouter>
        <ResourceReview markId={42} />
      </MemoryRouter>,
    );
    expect(await screen.findByText("resource.review.noneMatched")).toBeInTheDocument();
    expect(api.getPathMarkResources).toHaveBeenCalledWith(
      42,
      { page: 1, pageSize: 50 },
      expect.anything(),
    );
    expect(api.getFilesMissingResources).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});
