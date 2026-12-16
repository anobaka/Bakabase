import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import GuidedResource from "../GuidedResource";
import { parseMarkConfig } from "../../utils";

import { PathMarkType, PathFilterFsType } from "@/sdk/constants";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../ResourceMarkConfig", () => ({ default: () => null }));
vi.mock("@/components/bakaui", () => ({
  Button: ({ children, onPress, ...props }: any) => (
    <button aria-pressed={props["aria-pressed"]} onClick={onPress}>
      {children}
    </button>
  ),
}));

const config = {
  ...parseMarkConfig(undefined, PathMarkType.Resource),
  fsTypeFilter: PathFilterFsType.File,
};
const updateConfig = vi.fn();
const props = { config, updateConfig, loading: false, failed: false, retry: vi.fn() };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("extension group shortcuts", () => {
  it("uses the current catalog including renames and never invents defaults for an empty installation", () => {
    const { rerender } = render(<GuidedResource {...props} groups={[]} />);

    expect(screen.getByText("pathMarkGuide.emptyGroups")).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(5);
    const group = { id: 491, name: "Layout artwork", extensions: [".psd"] };

    rerender(<GuidedResource {...props} groups={[group]} />);
    fireEvent.click(screen.getByText("Layout artwork"));
    expect(updateConfig).toHaveBeenCalledWith({ extensions: [], extensionGroupIds: [491] });
    rerender(<GuidedResource {...props} groups={[{ ...group, name: "Cover designs" }]} />);
    expect(screen.queryByText("Layout artwork")).toBeNull();
    expect(screen.getByText("Cover designs")).toBeTruthy();
  });
  it("never drops custom filters by opening, collapsing, or canceling replacement", () => {
    const groups = [
      { id: 7, name: "A" },
      { id: 13, name: "B" },
    ];

    render(
      <GuidedResource
        {...props}
        config={{ ...config, extensions: [".custom"], extensionGroupIds: [13, 7] }}
        groups={groups}
      />,
    );
    fireEvent.click(screen.getByText("pathMarkGuide.collapse"));
    expect(screen.getByText(/B, A, .custom/)).toBeTruthy();
    fireEvent.click(screen.getByText("pathMarkGuide.shortcuts"));
    fireEvent.click(screen.getByText("common.action.cancel"));
    expect(updateConfig).not.toHaveBeenCalled();
  });
});
