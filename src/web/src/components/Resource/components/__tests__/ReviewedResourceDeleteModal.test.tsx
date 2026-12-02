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
    title,
  }: {
    title: string;
    visible: boolean;
    children: ReactNode;
    footer: {
      actions: string[];
      okProps: { children: string; isDisabled: boolean };
      cancelProps: { isDisabled: boolean };
    };
    onOk: () => boolean | Promise<boolean>;
    onClose: () => void;
  }) =>
    visible && (
      <div role="dialog" aria-label={title}>
        {children}
        <button disabled={footer.cancelProps.isDisabled} onClick={onClose}>
          close
        </button>
        {footer.actions.includes("ok") && (
          <button disabled={footer.okProps.isDisabled} onClick={() => void onOk()}>
            {footer.okProps.children}
          </button>
        )}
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
const groups = [{ planId: 4, groupId: 8, keeperResourceId: 30, resourceIds: ids }];
const items = [
  { id: 31, path, action: "record" },
  { id: 32, path: "/shared/cover.jpg", action: "record" },
];
const review = { revision: "records-token", directFileRevision: "direct-files-token", items };
const ok = (data: unknown) => ({ code: 0, data });
const remove = () => screen.getByRole("button", { name: "common.action.delete" });
const choice = () => screen.getByRole("checkbox");
function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  api.preview.mockReset().mockResolvedValue(ok(review));
  api.apply.mockReset().mockResolvedValue(ok({ deletedIds: ids, failedIds: [] }));
});
afterEach(cleanup);

it.each([false, true])(
  "sends only the metadata preview, then immediately applies the chosen mode (files %s)",
  async (files) => {
    const user = userEvent.setup(),
      onDeleted = vi.fn();
    const modal = render(
      <ReviewedResourceDeleteModal ids={ids} onDeleted={onDeleted} comparisonGroups={groups} />,
    );
    await screen.findByText(path);
    modal.rerender(
      <ReviewedResourceDeleteModal
        ids={[...ids]}
        onDeleted={onDeleted}
        comparisonGroups={groups.map((g) => ({ ...g }))}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(items.map((item) => item.path));
    const choiceControl = choice();
    await user.click(choiceControl);
    await user.click(choiceControl);
    if (files) await user.click(choiceControl);
    expect(rows.map((row) => row.textContent)).toEqual(items.map((item) => item.path));
    expect(screen.queryAllByText("resource.deleteReview.permanentWarning")).toHaveLength(
      files ? 1 : 0,
    );
    expect(api.preview).toHaveBeenCalledExactlyOnceWith(
      { ids, comparisonGroups: groups, deleteFiles: false },
      expect.anything(),
    );
    await user.click(remove());
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(ids));
    expect(api.apply).toHaveBeenCalledExactlyOnceWith(
      {
        ids,
        comparisonGroups: groups,
        deleteFiles: files,
        revision: files ? "direct-files-token" : "records-token",
      },
      expect.anything(),
    );
    expect(api.preview).toHaveBeenCalledTimes(1);
  },
);

it("preserves explicit selections including the keeper when deleting the whole group", async () => {
  const user = userEvent.setup(),
    all = [30, ...ids],
    allGroups = [{ ...groups[0], resourceIds: all }],
    onDeleted = vi.fn();
  api.preview.mockResolvedValue(
    ok({ ...review, items: [{ id: 30, path: "/keeper", action: "record" }, ...items] }),
  );
  api.apply.mockResolvedValue(ok({ deletedIds: all, failedIds: [] }));
  render(
    <ReviewedResourceDeleteModal ids={all} comparisonGroups={allGroups} onDeleted={onDeleted} />,
  );
  await screen.findByText("/keeper");
  await user.click(choice());
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toEqual({
    ids: all,
    comparisonGroups: allGroups,
    revision: review.directFileRevision,
    deleteFiles: true,
  });
  expect(onDeleted).toHaveBeenCalledWith(all);
});

it("allows cancelling after choosing file deletion, and locks dismissal only while apply is running", async () => {
  const user = userEvent.setup();
  const first = render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(screen.getByRole("button", { name: "close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.apply).not.toHaveBeenCalled();
  first.unmount();
  const pending = deferred();
  api.apply.mockReturnValueOnce(pending.promise);
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  expect(choice()).toBeDisabled();
  expect(screen.getByRole("button", { name: "close" })).toBeDisabled();
  await act(async () =>
    pending.resolve(ok({ deletedIds: ids, keptFiles: null, recoveryPaths: null })),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.apply).toHaveBeenCalledTimes(1);
});

it("shows only pre-existing exceptions on the list, and actual retained disk paths after applying", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  api.preview.mockResolvedValue(
    ok({ ...review, items: [...items, { id: 33, path: "/moved", action: "locked" }] }),
  );
  api.apply.mockResolvedValue(
    ok({
      deletedIds: ids,
      failedIds: [],
      keptFiles: [{ id: 32, path: items[1].path, action: "keep", reason: "shared" }],
    }),
  );
  render(<ReviewedResourceDeleteModal ids={[31, 32, 33]} onDeleted={onDeleted} />);
  await screen.findByText("resource.deleteReview.locked");
  await user.click(choice());
  await user.click(remove());
  await screen.findByRole("dialog", { name: "resource.deleteReview.result" });
  expect(screen.getByText("resource.deleteReview.kept")).toBeVisible();
  expect(screen.getByText("resource.deleteReview.keep.shared")).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByText(items[1].path)).toBeVisible();
  expect(screen.queryByText(path)).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "common.action.delete" })).toBeNull();
  expect(onDeleted).toHaveBeenCalledWith(ids);
});

it("retains failed paths and recovery locations; retry reopens only unfinished records", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  api.apply.mockResolvedValueOnce(
    ok({ deletedIds: [31], failedIds: [32], recoveryPaths: ["/recovered-b"] }),
  );
  api.preview
    .mockResolvedValueOnce(ok(review))
    .mockResolvedValueOnce(ok({ ...review, items: [items[1]] }));
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={onDeleted} comparisonGroups={groups} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await screen.findByText("/recovered-b");
  expect(screen.getByText("resource.deleteReview.retainedRecord")).toBeVisible();
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith([31]);
  await user.click(screen.getByRole("button", { name: "resource.deleteReview.reviewFailed" }));
  await screen.findByText(items[1].path);
  expect(remove()).toBeEnabled();
  expect(api.apply).toHaveBeenCalledTimes(1);
  expect(api.preview.mock.lastCall?.[0]).toEqual({
    ids: [32],
    deleteFiles: false,
    comparisonGroups: [{ ...groups[0], resourceIds: [32] }],
  });
});

it("requires a real new decision on changed records and stops on a dissolved group", async () => {
  const user = userEvent.setup(),
    onSelectionChanged = vi.fn();
  api.apply
    .mockResolvedValueOnce(ok({ reviewChanged: true }))
    .mockResolvedValueOnce(ok({ selectionChanged: true }));
  api.preview
    .mockResolvedValueOnce(ok(review))
    .mockResolvedValueOnce(
      ok({
        ...review,
        directFileRevision: "new-token",
        items: [{ ...items[0], path: "/new-path" }, items[1]],
      }),
    );
  render(
    <ReviewedResourceDeleteModal
      ids={ids}
      onDeleted={vi.fn()}
      comparisonGroups={groups}
      onSelectionChanged={onSelectionChanged}
    />,
  );
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await screen.findByText("/new-path");
  expect(screen.getByText("resource.deleteReview.changed")).toBeVisible();
  expect(api.apply).toHaveBeenCalledTimes(1);
  expect(api.preview.mock.calls.map(([v]) => v.deleteFiles)).toEqual([false, false]);
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({ revision: "new-token", deleteFiles: true });
  expect(onSelectionChanged).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows the server error on an unsuccessful apply and leaves confirmation available after reloading", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  api.apply.mockResolvedValueOnce({ code: 503, message: "storage is offline" });
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={onDeleted} />);
  await screen.findByText(path);
  await user.click(remove());
  expect(await screen.findByRole("alert")).toHaveTextContent("storage is offline");
  await waitFor(() => expect(remove()).toBeEnabled());
  expect(onDeleted).not.toHaveBeenCalled();
  expect(api.preview.mock.calls.map(([v]) => v.deleteFiles)).toEqual([false, false]);
});

it("keeps record removal available on older servers without attempting a disk preview", async () => {
  const user = userEvent.setup();
  api.preview.mockResolvedValue(ok({ ...review, directFileRevision: undefined }));
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={vi.fn()} />);
  await screen.findByText(path);
  expect(choice()).toBeDisabled();
  expect(screen.getByText("resource.deleteReview.unsupported")).toBeVisible();
  await user.click(remove());
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({
    deleteFiles: false,
    revision: review.revision,
  });
  expect(api.preview).toHaveBeenCalledTimes(1);
});
