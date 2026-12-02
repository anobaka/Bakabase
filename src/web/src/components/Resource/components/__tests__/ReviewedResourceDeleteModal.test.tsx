import type { ReactNode } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
      cancelProps: { isDisabled: boolean; children?: string };
    };
    onOk: () => boolean | Promise<boolean>;
    onClose: () => void;
  }) =>
    visible && (
      <div role="dialog" aria-label={title}>
        {children}
        <button disabled={footer.cancelProps.isDisabled} onClick={onClose}>
          {footer.cancelProps.children ?? "close"}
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
  expect(screen.getByText("resource.deleteReview.failure.unknown")).toBeVisible();
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith([31]);
  await user.click(screen.getByRole("button", { name: "resource.deleteReview.retryFileDeletion" }));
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
  api.preview.mockResolvedValueOnce(ok(review)).mockResolvedValueOnce(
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

it("groups eight failures by cause and the operation/native error without repeating a diagnostic per path", async () => {
  const user = userEvent.setup();
  const batch = Array.from({ length: 8 }, (_, i) => 101 + i);
  const items = batch.map((id) => ({ id, path: "/library/" + id, action: "record" }));
  api.preview.mockResolvedValue(ok({ ...review, items }));
  api.apply.mockResolvedValue(
    ok({
      deletedIds: [],
      failedIds: batch,
      failedItems: batch.map((id, i) =>
        i < 6
          ? {
              id,
              reason: "permissionDenied",
              operation: i < 5 ? "open" : "unlink",
              nativeDomain: "errno",
              nativeCode: 13,
              nativeMessage: "Permission denied",
            }
          : {
              id,
              reason: "pendingShareDelete",
              operation: "rmdir",
              nativeDomain: "errno",
              nativeCode: 39,
              nativeMessage: "Directory not empty",
            },
      ),
    }),
  );
  render(<ReviewedResourceDeleteModal ids={batch} onDeleted={vi.fn()} />);
  await screen.findByText("/library/101");
  await user.click(choice());
  await user.click(remove());
  const dialog = await screen.findByRole("dialog", { name: "resource.deleteReview.result" });
  for (const key of ["permissionDenied", "pendingShareDelete"])
    expect(
      within(dialog).getAllByRole("heading", { name: "resource.deleteReview.failure." + key }),
    ).toHaveLength(1);
  const deniedOpen = within(dialog).getByRole("list", {
    name: /permissionDenied.*operation.open.*errno 13/,
  });
  expect(
    within(deniedOpen)
      .getAllByRole("listitem")
      .map((x) => x.textContent),
  ).toEqual(batch.slice(0, 5).map((id) => "/library/" + id));
  const deniedUnlink = within(dialog).getByRole("list", {
    name: /permissionDenied.*operation.unlink/,
  });
  expect(within(deniedUnlink).getByText("/library/106")).toBeVisible();
  expect(within(dialog).getAllByText(/errno 39.*Directory not empty/)).toHaveLength(1);
  expect(within(dialog).getAllByRole("listitem")).toHaveLength(8);
});

it("acknowledges when an older server omitted a failure reason and retries the same extant groups", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  api.apply.mockResolvedValueOnce(ok({ deletedIds: [], failedIds: ids }));
  render(<ReviewedResourceDeleteModal ids={ids} onDeleted={onDeleted} comparisonGroups={groups} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  expect(screen.getAllByText("resource.deleteReview.failure.unknown")).toHaveLength(1);
  expect(
    screen.getByRole("button", { name: "resource.deleteReview.retryFileDeletion" }),
  ).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "resource.deleteReview.retryFileDeletion" }));
  await waitFor(() => expect(remove()).toBeEnabled());
  expect(api.preview.mock.lastCall?.[0]).toEqual({
    ids,
    deleteFiles: false,
    comparisonGroups: groups,
  });
  await user.click(remove());
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith(ids);
  expect(api.apply.mock.lastCall?.[0]).toMatchObject({
    ids,
    deleteFiles: true,
    comparisonGroups: groups,
  });
});

it("keeps the paths and reasons visible when the previous keeper is gone on retry, without bypassing the group guard", async () => {
  const user = userEvent.setup(),
    refresh = vi.fn(),
    all = [30, 31],
    guard = [{ planId: 4, groupId: 8, keeperResourceId: 30, resourceIds: all }];
  api.preview
    .mockResolvedValueOnce(
      ok({ ...review, items: [{ id: 30, path: "/old-keeper", action: "record" }, items[0]] }),
    )
    .mockResolvedValueOnce(ok({ selectionChanged: true, revision: "", items: [] }));
  api.apply.mockResolvedValueOnce(
    ok({
      deletedIds: [30],
      failedIds: [31],
      failedItems: [{ id: 31, reason: "readOnly", nativeDomain: "win32", nativeCode: 19 }],
    }),
  );
  render(
    <ReviewedResourceDeleteModal
      ids={all}
      comparisonGroups={guard}
      onDeleted={vi.fn()}
      onSelectionChanged={refresh}
    />,
  );
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await user.click(
    await screen.findByRole("button", { name: "resource.deleteReview.retryFileDeletion" }),
  );
  await screen.findByText("resource.deleteReview.retryGroupChanged");
  expect(screen.getByText(path)).toBeVisible();
  expect(screen.getByText("Win32 19")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "resource.deleteReview.returnToResults" }),
  ).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "resource.deleteReview.retryFileDeletion" }),
  ).toBeNull();
  expect(api.apply).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledOnce();
});

it("removes eight pending-share records only after explicit metadata-only confirmation, independent of old groups", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  const batch = Array.from({ length: 8 }, (_, i) => 110 + i);
  const records = batch.map((id) => ({ id, path: "/old-group/" + id, action: "record" }));
  const group = { planId: 3, groupId: 7, keeperResourceId: 90, resourceIds: batch };
  api.preview
    .mockResolvedValueOnce(ok({ ...review, items: records }))
    .mockResolvedValueOnce(ok({ ...review, items: records, revision: "fallback-records" }));
  api.apply
    .mockResolvedValueOnce(
      ok({
        deletedIds: [],
        failedIds: batch,
        failedItems: batch.map((id) => ({
          id,
          reason: "pendingShareDelete",
          operation: "rmdir",
          nativeDomain: "errno",
          nativeCode: 39,
        })),
      }),
    )
    .mockResolvedValueOnce(ok({ deletedIds: batch, failedIds: [] }));
  render(
    <ReviewedResourceDeleteModal ids={batch} comparisonGroups={[group]} onDeleted={onDeleted} />,
  );
  await screen.findByText(records[0].path);
  await user.click(choice());
  await user.click(remove());
  const receipt = await screen.findByRole("dialog", { name: "resource.deleteReview.result" });
  expect(
    within(receipt).getByRole("button", { name: "resource.deleteReview.retryFileDeletion" }),
  ).toBeEnabled();
  await user.click(
    within(receipt).getByRole("button", { name: "resource.deleteReview.recordsOnlyTitle" }),
  );
  const confirm = await screen.findByRole("dialog", {
    name: "resource.deleteReview.recordsOnlyTitle",
  });
  const scoped = within(confirm);
  await scoped.findByText(records[7].path);
  expect(scoped.getByText("resource.deleteReview.recordsOnlyBody")).toBeVisible();
  expect(scoped.queryByRole("checkbox")).toBeNull();
  expect(api.apply).toHaveBeenCalledTimes(1);
  expect(api.preview.mock.lastCall?.[0]).toEqual({ ids: batch, deleteFiles: false });
  await user.click(
    scoped.getByRole("button", { name: "resource.deleteReview.confirmRecordsOnly" }),
  );
  expect(api.apply.mock.lastCall?.[0]).toEqual({
    ids: batch,
    deleteFiles: false,
    revision: "fallback-records",
  });
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith(batch);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("after partial success keeps locked, absent, and renamed resources out of the new record-only selection", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  const all = [30, 31, 32, 33, 34, 35, 36];
  const records = all.map((id) => ({ id, path: "/albums/" + id, action: "record" }));
  api.preview
    .mockResolvedValueOnce(ok({ ...review, items: records }))
    .mockResolvedValueOnce(
      ok({
        ...review,
        items: [
          records[1],
          { ...records[2], action: "locked" },
          { ...records[3], action: "absent" },
          { ...records[4], path: "/different" },
        ],
      }),
    )
    .mockResolvedValueOnce(ok({ ...review, revision: "reduced", items: [records[1]] }));
  api.apply
    .mockResolvedValueOnce(
      ok({
        deletedIds: [30, 36],
        failedIds: [31, 32, 33, 34, 35],
        failedItems: [
          ...[31, 32, 33, 34].map((id) => ({ id, reason: "pendingShareDelete" })),
          { id: 35, reason: "locked" },
        ],
        keptFiles: [{ ...records[6], action: "keep", reason: "shared" }],
      }),
    )
    .mockResolvedValueOnce(ok({ deletedIds: [31], failedIds: [] }));
  render(
    <ReviewedResourceDeleteModal
      ids={all}
      onDeleted={onDeleted}
      comparisonGroups={[{ planId: 4, groupId: 8, keeperResourceId: 30, resourceIds: all }]}
    />,
  );
  await screen.findByText(records[0].path);
  await user.click(choice());
  await user.click(remove());
  await user.click(
    await screen.findByRole("button", { name: "resource.deleteReview.recordsOnlyTitle" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "resource.deleteReview.recordsOnlyTitle",
  });
  const local = within(dialog);
  const action = local.getByRole("button", { name: "resource.deleteReview.confirmRecordsOnly" });
  await waitFor(() => expect(action).toBeEnabled());
  expect(api.preview.mock.calls.slice(1).map(([body]) => body)).toEqual([
    { ids: [31, 32, 33, 34], deleteFiles: false },
    { ids: [31], deleteFiles: false },
  ]);
  expect(local.getByText("resource.deleteReview.recordPathChanged")).toBeVisible();
  expect(local.getByText("resource.deleteReview.absent")).toBeVisible();
  expect(local.getByText("resource.deleteReview.locked")).toBeVisible();
  expect(api.apply).toHaveBeenCalledTimes(1);
  await user.click(action);
  expect(api.apply.mock.lastCall?.[0]).toEqual({
    ids: [31],
    deleteFiles: false,
    revision: "reduced",
  });
  expect(onDeleted.mock.calls).toEqual([[[30, 36]], [[31]]]);
});

it("still offers an explicit record-only choice after a guarded file retry reports a dissolved group, and cancellation does not apply it", async () => {
  const user = userEvent.setup(),
    onDeleted = vi.fn();
  api.apply.mockResolvedValueOnce(ok({ deletedIds: [], failedIds: ids }));
  api.preview
    .mockResolvedValueOnce(ok(review))
    .mockResolvedValueOnce(ok({ selectionChanged: true, items: [], revision: "" }))
    .mockResolvedValueOnce(ok(review));
  render(<ReviewedResourceDeleteModal ids={ids} comparisonGroups={groups} onDeleted={onDeleted} />);
  await screen.findByText(path);
  await user.click(choice());
  await user.click(remove());
  await user.click(
    await screen.findByRole("button", { name: "resource.deleteReview.retryFileDeletion" }),
  );
  await screen.findByText("resource.deleteReview.retryGroupChanged");
  await user.click(screen.getByRole("button", { name: "resource.deleteReview.recordsOnlyTitle" }));
  const dialog = await screen.findByRole("dialog", {
    name: "resource.deleteReview.recordsOnlyTitle",
  });
  await within(dialog).findByText(path);
  await user.click(within(dialog).getByRole("button", { name: "close" }));
  expect(api.apply).toHaveBeenCalledTimes(1);
  expect(onDeleted).not.toHaveBeenCalled();
  expect(screen.getByText("resource.deleteReview.retryGroupChanged")).toBeVisible();
});
