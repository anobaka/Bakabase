import type * as HeroUI from "@heroui/react";
import type { ReactNode } from "react";
import type { BakabaseAbstractionsModelsInputPathMarkCopyInputModel as CopyRequest } from "@/sdk/Api";

import { cleanup, render, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, it, expect, vi } from "vitest";

import CopyMarksModal from "../index";
import { setStorageKey } from "../model";

const api = vi.hoisted(() => ({
  marks: vi.fn(),
  copy: vi.fn(),
  children: vi.fn(),
  sources: vi.fn(),
  ok: vi.fn(),
  warn: vi.fn(),
  fail: vi.fn(),
  t: (key: string) => key,
}));

vi.mock("@/sdk/BApi", () => ({
  default: {
    pathMark: { getAllPathMarks: api.marks, copyPathMarks: api.copy },
    extensionGroup: { getAllExtensionGroups: async () => ({ code: 0, data: [] }) },
    file: {
      getTopLevelFileSystemEntryNames: api.children,
      getIwFsEntry: async () => ({ code: 0, data: { type: 100 } }),
    },
  },
}));
vi.mock("@/features/management/api", () => ({ getManagementSources: api.sources }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: api.t }) }));
vi.mock("../../MarkDescription", () => ({ default: () => null }));
vi.mock("@/components/FileSystemSelector", () => ({
  FileSystemSelectorButton: ({
    fileSystemSelectorProps: p,
  }: {
    fileSystemSelectorProps: { onSelected: (item: { path: string }) => void };
  }) => <button onClick={() => p.onSelected({ path: "/Archive" })}>change target</button>,
}));
vi.mock("@heroui/react", async (importOriginal) => {
  const Part = ({ children }: { children: ReactNode }) => <div>{children}</div>;

  return {
    ...(await importOriginal<typeof HeroUI>()),
    Drawer: ({ children }: { children: ReactNode }) => <aside>{children}</aside>,
    DrawerBody: Part,
    DrawerContent: Part,
    DrawerFooter: Part,
    DrawerHeader: Part,
  };
});
vi.mock("@/components/bakaui", () => ({
  toast: { success: api.ok, warning: api.warn, danger: api.fail },
  Spinner: () => null,
  Chip: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Input: ({ value, onValueChange }: { value: string; onValueChange: (v: string) => void }) => (
    <input value={value} onChange={(e) => onValueChange(e.target.value)} />
  ),
  Button: ({
    children,
    onPress,
    isDisabled,
    title,
  }: {
    children: ReactNode;
    onPress: () => void;
    isDisabled: boolean;
    title?: string;
  }) => (
    <button disabled={isDisabled} title={title} onClick={onPress}>
      {children}
    </button>
  ),
  Checkbox: ({
    children,
    isSelected,
    onValueChange,
  }: {
    children: ReactNode;
    isSelected: boolean;
    onValueChange: (value: boolean) => void;
  }) => (
    <label>
      <input
        checked={isSelected}
        type="checkbox"
        onChange={(e) => onValueChange(e.target.checked)}
      />
      {children}
    </label>
  ),
  Modal: ({
    children,
    onOk,
    onClose,
    footer,
  }: {
    children: ReactNode;
    onOk: () => Promise<boolean | void>;
    onClose?: () => void;
    footer: { startContent?: ReactNode; okProps: { children: string; isDisabled?: boolean } };
  }) => (
    <div>
      {children}
      {footer.startContent}
      <button
        disabled={footer.okProps.isDisabled}
        onClick={async () => {
          if ((await onOk()) !== false) onClose?.();
        }}
      >
        {footer.okProps.children}
      </button>
    </div>
  ),
}));
const definitions = [
  { path: "/Source", id: 1, type: 1, configJson: '{"matchMode":1,"layer":2}', priority: 10 },
  {
    path: "/Source",
    id: 2,
    type: 2,
    configJson: '{"matchMode":1,"layer":1,"propertyId":7}',
    priority: 15,
  },
  {
    path: "/Source/Done",
    id: 3,
    type: 3,
    configJson: '{"matchMode":1,"layer":1,"mediaLibraryId":8}',
    priority: 22,
  },
];
const owner = { isLocal: true, available: true, serverId: "server", libraryEpoch: "epoch" };
const copyResult = (input: CopyRequest, statuses: string[]) => ({
  code: 0,
  data: {
    rows: statuses.map((status) => ({ status })),
    revision: "version-1",
    previewChanged: false,
    createdCount: input.previewOnly ? 0 : statuses.filter((s) => s !== "duplicate").length,
  },
});
const openSource = async () => {
  const btn = screen.getByRole("button", { name: "pathMarkCopy.source.title" });

  await waitFor(() => expect(btn).toBeEnabled());
  fireEvent.click(btn);
  const drawer = within(screen.getByRole("complementary"));

  fireEvent.click(drawer.getByTitle("/Source"));
  fireEvent.click(drawer.getByText("pathMarkCopy.useFolder"));
  await screen.findByText("pathMarkCopy.pickMarks");
};
const apply = () => screen.getByText("pathMarkCopy.apply");

beforeEach(() => {
  vi.resetAllMocks();
  api.sources.mockResolvedValue([owner]);
  api.marks.mockResolvedValue({ code: 0, data: definitions });
  api.children.mockImplementation(async ({ root }) => ({
    code: 0,
    data:
      root === "/Target"
        ? [
            { isDirectory: true, path: "/Target/Published" },
            { isDirectory: true, path: "/outside" },
          ]
        : [],
  }));
  api.copy.mockImplementation(async (input: CopyRequest) =>
    copyResult(
      input,
      input.items.map((item) =>
        item.targetPath === "/Target/Done"
          ? "missing"
          : item.sourceId === 1
            ? "duplicate"
            : "ready",
      ),
    ),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("blocks missing folders, lets a user skip or remap them, and rebuilds automatic targets on destination change", async () => {
  const changed = vi.fn();

  render(<CopyMarksModal targetPath="/Target" onChanged={changed} />);
  await openSource();
  await screen.findByText("pathMarkCopy.status.duplicate");
  expect(apply()).toBeEnabled();
  fireEvent.click(screen.getByText("pathMarkCopy.nested"));
  expect(apply()).toBeDisabled();
  await screen.findByText("pathMarkCopy.status.missing");
  expect(apply()).toBeDisabled();
  fireEvent.click(screen.getByText("Source/Done"));
  await screen.findByText("pathMarkCopy.status.skipped");
  await waitFor(() => expect(apply()).toBeEnabled());
  fireEvent.click(screen.getByText("Source/Done"));
  fireEvent.click(await screen.findByText("pathMarkCopy.chooseFolder"));
  const drawer = within(screen.getByRole("complementary"));
  const folder = await drawer.findByTitle("/Target/Published");

  expect(drawer.queryByTitle("/outside")).toBeNull();
  fireEvent.click(folder);
  fireEvent.click(drawer.getByText("pathMarkCopy.useFolder"));
  await screen.findByText("pathMarkCopy.status.manual");
  expect(api.copy.mock.calls.at(-1)?.[0].items[2].targetPath).toBe("/Target/Published");
  fireEvent.click(screen.getByText("change target"));
  await screen.findByText("pathMarkCopy.status.auto");
  fireEvent.click(apply());
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  const [request, query] = api.copy.mock.calls.at(-1)!;

  expect(query).toEqual({ targetRoot: "/Archive" });
  expect(request).toMatchObject({
    revision: "version-1",
    previewOnly: false,
    confirmConflicts: false,
  });
  expect(request.items[2]).toMatchObject({
    targetPath: "/Archive/Done",
    sourceId: 3,
    sourcePath: "/Source/Done",
  });
});

it("requires explicit conflict confirmation and invalidates it on a fresh preview", async () => {
  api.copy.mockImplementation(async (input: CopyRequest) =>
    input.previewOnly
      ? copyResult(input, ["ready", "conflict"])
      : {
          code: 0,
          data: {
            ...copyResult(input, ["ready", "conflict"]).data,
            previewChanged: true,
            createdCount: 0,
          },
        },
  );
  const changed = vi.fn();

  render(<CopyMarksModal targetPath="/Target" onChanged={changed} />);
  await openSource();
  const confirm = await screen.findByText("pathMarkCopy.conflict");

  expect(apply()).toBeDisabled();
  fireEvent.click(confirm);
  expect(apply()).toBeEnabled();
  fireEvent.click(apply());
  await waitFor(() => expect(api.warn).toHaveBeenCalledWith("pathMarkCopy.changed"));
  expect(api.copy.mock.calls[1][0].confirmConflicts).toBe(true);
  await screen.findByText("pathMarkCopy.conflict");
  expect(apply()).toBeDisabled();
  expect(changed).not.toHaveBeenCalled();
});

it("reuses a saved set without the original marks and blocks a switch to another library before writing", async () => {
  const changed = vi.fn();
  const first = render(<CopyMarksModal targetPath="/Target" onChanged={changed} />);

  await openSource();
  fireEvent.click(await screen.findByText("pathMarkCopy.saveSet"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Art project" } });
  fireEvent.click(screen.getByText("common.action.save"));
  await screen.findByText("Art project");
  expect(localStorage.getItem(setStorageKey("server", "epoch")!)).not.toContain("/Source");
  first.unmount();
  api.marks.mockResolvedValue({ code: 0, data: [] });
  render(<CopyMarksModal targetPath="/New" onChanged={changed} />);
  fireEvent.click(await screen.findByText("Art project"));
  await waitFor(() => expect(apply()).toBeEnabled());
  const items = api.copy.mock.calls.at(-1)![0].items;

  expect(items).toHaveLength(2);
  expect(items[1]).not.toHaveProperty("sourceId");
  expect(items[1]).not.toHaveProperty("sourcePath");
  api.sources.mockResolvedValue([{ ...owner, libraryEpoch: "changed" }]);
  fireEvent.click(apply());
  await waitFor(() => expect(api.fail).toHaveBeenCalled());
  expect(api.copy.mock.calls.some(([r]) => !r.previewOnly)).toBe(false);
  expect(changed).not.toHaveBeenCalled();
});
