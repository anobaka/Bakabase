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
    onClose,
  }: {
    visible: boolean;
    children: ReactNode;
    footer: {
      okProps: { children: string; isDisabled: boolean };
      cancelProps: { isDisabled: boolean };
    };
    onOk: () => boolean;
    onClose: () => void;
  }) =>
    visible && (
      <div role="dialog">
        {children}
        <button disabled={footer.cancelProps.isDisabled} onClick={onClose}>
          close
        </button>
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
const metadata = {
  revision: "records-1",
  items: review.items.map((item) => ({ id: item.id, path: item.path, action: "record" })),
};
function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const remove = () => screen.getByRole("button", { name: "common.action.delete" });
const choice = () => screen.getByRole("checkbox");
const intents = () => api.preview.mock.calls.map(([input]) => input.deleteFiles);
const ok = (data: unknown) => ({ code: 0, data });
beforeEach(() => {
  api.preview
    .mockReset()
    .mockImplementation(({ deleteFiles }) => Promise.resolve(ok(deleteFiles ? review : metadata)));
  api.apply.mockReset().mockResolvedValue(ok({ deletedIds: ids, failedIds: [] }));
});
afterEach(cleanup);

it("opens and confirms records without a filesystem request, across host re-renders", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  const modal = render(
    <ReviewedResourceDeleteModal
      ids={ids}
      onDeleted={onDeleted}
      comparisonGroups={comparisonGroups}
    />,
  );
  await screen.findByText(path);
  modal.rerender(
    <ReviewedResourceDeleteModal
      ids={[...ids]}
      comparisonGroups={comparisonGroups.map((g) => ({ ...g }))}
      onDeleted={onDeleted}
    />,
  );
  expect(screen.getAllByText("resource.deleteReview.record")).toHaveLength(2);
  await user.click(remove());
  await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(ids));
  expect(intents()).toEqual([false]);
  expect(api.apply).toHaveBeenCalledExactlyOnceWith(
    { ids, deleteFiles: false, comparisonGroups, revision: "records-1" },
    expect.anything(),
  );
});

it("checks files on demand and reuses a pending check across checkbox toggles and confirmation", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn(),
    disk = deferred();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? disk.promise : Promise.resolve(ok(metadata)),
  );
  render(
    <ReviewedResourceDeleteModal
      ids={ids}
      onDeleted={onDeleted}
      comparisonGroups={comparisonGroups}
    />,
  );
  await screen.findByText(path);
  await user.click(choice());
  await user.click(choice());
  await user.click(choice());
  expect(intents()).toEqual([false, true]);
  expect(screen.getByText(path)).toBeVisible();
  await user.click(remove());
  expect(screen.getByText("resource.deleteReview.confirmedCheck")).toBeVisible();
  expect(choice()).toBeEnabled();
  expect(api.apply).not.toHaveBeenCalled();
  await act(async () => disk.resolve(ok(review)));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(ids));
  expect(api.apply).toHaveBeenCalledExactlyOnceWith(
    { ids, deleteFiles: true, comparisonGroups, revision: "disk-1" },
    expect.anything(),
  );
});

it("withdraws an already-confirmed file deletion when the checkbox is cleared", async () => {
  const user = userEvent.setup(),
    disk = deferred(),
    actual = deferred();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? disk.promise : Promise.resolve(ok(metadata)),
  );
  api.apply.mockReturnValue(actual.promise);
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await user.click(choice());
  expect(api.apply).not.toHaveBeenCalled();
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({ deleteFiles: false, revision: "records-1" });
  expect(api.preview.mock.calls[1][1].signal.aborted).toBe(true);
  await act(async () => disk.resolve(ok(review)));
  expect(api.apply).toHaveBeenCalledTimes(1);
  expect(choice()).toBeDisabled();
  expect(screen.getByRole("button", { name: "close" })).toBeDisabled();
  await act(async () => actual.resolve(ok({ deletedIds: ids })));
});

it("closing while a confirmed file check is in progress aborts the preview without sending apply", async () => {
  const user = userEvent.setup(),
    disk = deferred();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? disk.promise : Promise.resolve(ok(metadata)),
  );
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await user.click(screen.getByRole("button", { name: "close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () => disk.resolve(ok(review)));
  expect(api.apply).not.toHaveBeenCalled();
  expect(api.preview.mock.calls[1][1].signal.aborted).toBe(true);
});

it("keeps metadata-only deletion available when the disk check fails", async () => {
  const user = userEvent.setup(),
    disk = deferred();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? disk.promise : Promise.resolve(ok(metadata)),
  );
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await act(async () => disk.reject(new Error("network share unavailable")));
  expect(screen.getByText("resource.deleteReview.fileCheckFailed")).toBeVisible();
  expect(remove()).toBeDisabled();
  await user.click(choice());
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({ revision: "records-1", deleteFiles: false });
  expect(intents()).toEqual([false, true]);
});

it("retains the choice made while metadata loads and shows protected file actions", async () => {
  const user = userEvent.setup(),
    records = deferred();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? Promise.resolve(ok(review)) : records.promise,
  );
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await user.click(choice());
  expect(intents()).toEqual([false]);
  expect(remove()).toBeDisabled();
  await act(async () => records.resolve(ok(metadata)));
  expect(await screen.findByText("resource.deleteReview.keep.shared")).toBeVisible();
  expect(screen.getByText("resource.deleteReview.file")).toBeVisible();
  await user.click(choice());
  await user.click(choice());
  expect(intents()).toEqual([false, true]);
});

it("requires a fresh decision when an early file confirmation no longer matches the displayed paths", async () => {
  const user = userEvent.setup(),
    disk = deferred();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? disk.promise : Promise.resolve(ok(metadata)),
  );
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  const current = {
    ...review,
    revision: "disk-2",
    recordOnlyRevision: "records-2",
    items: review.items.map((i) => ({ ...i, path: "/renamed/" + i.id })),
  };
  await act(async () => disk.resolve(ok(current)));
  expect(await screen.findByText("resource.deleteReview.changed")).toBeVisible();
  expect(screen.getByText("/renamed/31")).toBeVisible();
  expect(api.apply).not.toHaveBeenCalled();
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({ revision: "disk-2", deleteFiles: true });
});

it("does not automatically reapply after the mutation endpoint reports a stale disk revision", async () => {
  const user = userEvent.setup(),
    nextDisk = deferred();
  api.apply.mockResolvedValueOnce(ok({ reviewChanged: true }));
  api.preview
    .mockResolvedValueOnce(ok(metadata))
    .mockResolvedValueOnce(ok(review))
    .mockResolvedValueOnce(ok(metadata))
    .mockReturnValueOnce(nextDisk.promise);
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await screen.findByText("resource.deleteReview.file");
  await user.click(remove());
  expect(await screen.findByText("resource.deleteReview.changed")).toBeVisible();
  expect(remove()).toBeDisabled();
  await act(async () => nextDisk.resolve(ok({ ...review, revision: "disk-2" })));
  expect(intents()).toEqual([false, true, false, true]);
  expect(api.apply).toHaveBeenCalledTimes(1);
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({ revision: "disk-2", deleteFiles: true });
});

it("does not send an early confirmation when the server finds a changed comparison group", async () => {
  const user = userEvent.setup(),
    disk = deferred(),
    onSelectionChanged = vi.fn();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? disk.promise : Promise.resolve(ok(metadata)),
  );
  render(
    <ReviewedResourceDeleteModal
      ids={ids}
      comparisonGroups={comparisonGroups}
      onDeleted={vi.fn()}
      onSelectionChanged={onSelectionChanged}
    />,
  );
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await act(async () => disk.resolve(ok({ selectionChanged: true, revision: "", items: [] })));
  expect(onSelectionChanged).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.apply).not.toHaveBeenCalled();
});

it("binds the early confirmation to the same paths on older servers without recordOnlyRevision", async () => {
  const user = userEvent.setup(),
    disk = deferred();
  api.preview.mockImplementation(({ deleteFiles }) =>
    deleteFiles ? disk.promise : Promise.resolve(ok(metadata)),
  );
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await act(async () => disk.resolve(ok({ ...review, recordOnlyRevision: undefined })));
  expect(intents()).toEqual([false, true]);
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({
    ids,
    deleteFiles: true,
    revision: "disk-1",
  });
});
