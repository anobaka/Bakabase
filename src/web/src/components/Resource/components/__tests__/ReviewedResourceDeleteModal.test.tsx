import type { ReactNode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import ReviewedResourceDeleteModal from "../ReviewedResourceDeleteModal";

const api = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }));
vi.mock("@/sdk/BApi", () => ({
  default: {
    resource: {
      previewResourceDeletion: api.preview,
      applyReviewedResourceDeletion: api.apply,
    },
  },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (s: string) => s }) }));
vi.mock("@/components/bakaui", () => ({
  Modal: ({
    visible,
    children,
    footer,
    onOk,
  }: {
    visible: boolean;
    children: ReactNode;
    footer: { okProps: { children: string; isDisabled: boolean } };
    onOk: () => Promise<boolean>;
  }) =>
    visible && (
      <div role="dialog">
        {children}
        <button disabled={footer.okProps.isDisabled} onClick={() => void onOk()}>
          {footer.okProps.children}
        </button>
      </div>
    ),
  Checkbox: ({
    isDisabled,
    isSelected,
    onValueChange,
    children,
  }: {
    isDisabled: boolean;
    isSelected: boolean;
    onValueChange: (value: boolean) => void;
    children: ReactNode;
  }) => (
    <label>
      <input
        type="checkbox"
        disabled={isDisabled}
        checked={isSelected}
        onChange={(e) => onValueChange(e.target.checked)}
      />
      {children}
    </label>
  ),
  Button: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => (
    <button onClick={onPress}>{children}</button>
  ),
  Pagination: () => null,
  toast: { success: vi.fn(), warning: vi.fn() },
}));

const path = "/volume/library/" + "Long folder name/".repeat(12) + "cover.jpg";
const ids = [31, 32];
const comparisonGroups = [{ planId: 4, groupId: 8, keeperResourceId: 30, resourceIds: ids }];
const review = {
  revision: "disk-1",
  recordOnlyRevision: "records-1",
  items: [
    { id: 31, path, action: "file" },
    { id: 32, path: "/shared", action: "keep", reason: "shared" },
  ],
};
const remove = () => screen.getByRole("button", { name: "common.action.delete" });
beforeEach(() => {
  api.preview.mockReset().mockResolvedValue({ code: 0, data: review });
  api.apply.mockReset().mockResolvedValue({ code: 0, data: { deletedIds: ids, failedIds: [] } });
});
afterEach(cleanup);

it("loads both choices once and immediately submits the selected file intent", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  render(
    <ReviewedResourceDeleteModal
      ids={ids}
      onDeleted={onDeleted}
      comparisonGroups={comparisonGroups}
    />,
  );
  await screen.findByText(path);
  expect(screen.getAllByText("resource.deleteReview.record")).toHaveLength(2);
  const choice = screen.getByRole("checkbox");
  await user.click(choice);
  expect(screen.getByText("resource.deleteReview.keep.shared")).toBeVisible();
  expect(screen.getByText("resource.deleteReview.file")).toBeVisible();
  expect(remove()).toBeEnabled();
  await user.click(choice);
  await user.click(choice);
  await user.click(remove());
  await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(ids));
  expect(api.preview).toHaveBeenCalledExactlyOnceWith(
    { ids, deleteFiles: true, comparisonGroups },
    expect.anything(),
  );
  expect(api.apply).toHaveBeenCalledExactlyOnceWith(
    { ids, deleteFiles: true, comparisonGroups, revision: "disk-1" },
    expect.anything(),
  );
});

it("can remove records with a separate token even when a disk path is protected", async () => {
  const user = userEvent.setup();
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("checkbox"));
  await user.click(remove());
  expect(api.preview).toHaveBeenCalledTimes(1);
  expect(api.apply).toHaveBeenCalledExactlyOnceWith(
    { ids, deleteFiles: false, revision: "records-1", comparisonGroups: undefined },
    expect.anything(),
  );
});

it("keeps the intended mode when the user selects files before the initial review arrives", async () => {
  let resolve!: (response: unknown) => void;
  api.preview.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const user = userEvent.setup();
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await user.click(screen.getByRole("checkbox"));
  expect(remove()).toBeDisabled();
  await act(async () => resolve({ code: 0, data: review }));
  expect(remove()).toBeEnabled();
  expect(screen.getByText("resource.deleteReview.file")).toBeVisible();
  expect(api.preview).toHaveBeenCalledTimes(1);
});

it("reloads a changed snapshot and requires confirmation of the updated action", async () => {
  const user = userEvent.setup();
  api.apply.mockResolvedValueOnce({ code: 0, data: { reviewChanged: true } });
  api.preview.mockResolvedValueOnce({ code: 0, data: review }).mockResolvedValueOnce({
    code: 0,
    data: {
      ...review,
      revision: "disk-2",
      items: review.items.map((item) => ({ ...item, action: "keep", reason: "shared" })),
    },
  });
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(screen.getByRole("checkbox"));
  await user.click(remove());
  await screen.findByText("resource.deleteReview.changed");
  await waitFor(() =>
    expect(screen.getAllByText("resource.deleteReview.keep.shared")).toHaveLength(2),
  );
  expect(api.preview).toHaveBeenCalledTimes(2);
  expect(api.apply).toHaveBeenCalledTimes(1);
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({ deleteFiles: true, revision: "disk-2" });
});

it("loads legacy per-intent tokens on open while keeping subsequent toggles local", async () => {
  api.preview
    .mockResolvedValueOnce({ code: 0, data: { ...review, recordOnlyRevision: null } })
    .mockResolvedValueOnce({
      code: 0,
      data: {
        revision: "legacy-records",
        items: review.items.map((i) => ({ ...i, action: "record" })),
      },
    });
  const user = userEvent.setup();
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  expect(api.preview.mock.calls.map(([input]) => input.deleteFiles)).toEqual([true, false]);
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("checkbox"));
  await user.click(remove());
  expect(api.preview).toHaveBeenCalledTimes(2);
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({
    deleteFiles: false,
    revision: "legacy-records",
  });
});
