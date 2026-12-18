import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import Popover from ".";

import { Button } from "@/components/bakaui-next/base";

afterEach(cleanup);

it("binds the theme and density to the same portal root as the slot classes", async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  const { container } = render(
    <Popover
      disableAnimation
      classNames={{ base: "page-menu", content: "page-panel" }}
      trigger={<Button>Tasks</Button>}
      onOpenChange={changed}
    >
      <span>In the portal</span>
    </Popover>,
  );

  await user.click(screen.getByRole("button", { name: "Tasks" }));
  const content = await screen.findByText("In the portal");
  const root = content.closest(".bk-root");

  expect(container.contains(content)).toBe(false);
  expect(root).toBe(screen.getByRole("dialog"));
  expect(root).toHaveClass("bk-workspace", "page-menu");
  expect(root).toHaveAttribute("data-bk-theme", "app");
  expect(root).toHaveAttribute("data-bk-density", "standard");
  expect(content.closest(".bk-float")).toHaveClass("page-panel");
  await user.keyboard("{Escape}");
  expect(changed).toHaveBeenLastCalledWith(false);
});

it("preserves an explicit theme and density on controlled overlays", async () => {
  render(
    <Popover
      disableAnimation
      visible
      data-bk-density="compact"
      data-bk-theme="light"
      trigger={<Button>Open</Button>}
    >
      <span>Nested actions</span>
    </Popover>,
  );
  const root = (await screen.findByText("Nested actions")).closest(".bk-root");

  expect(root).toHaveAttribute("data-bk-theme", "light");
  expect(root).toHaveAttribute("data-bk-density", "compact");
});
