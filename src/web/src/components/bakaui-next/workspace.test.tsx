import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { Button, Input } from "./base";
import { BakaUIProvider } from "./provider";
import { PageHeader } from "./workspace";

afterEach(cleanup);

it("keeps the page name independent of decorative artwork and exposes actions by keyboard", async () => {
  const user = userEvent.setup();
  const press = vi.fn();
  const key = vi.fn();

  render(
    <BakaUIProvider>
      <PageHeader
        actions={
          <Button startContent={<span>+</span>} onKeyDown={key} onPress={press}>
            Add
          </Button>
        }
        description="Connect to a server"
        eyebrow="Library"
        icon="devices"
        title="Devices"
      />
    </BakaUIProvider>,
  );
  expect(screen.getByRole("heading", { name: "Devices", level: 1 })).toBeVisible();
  expect(screen.queryByRole("img")).toBeNull();
  await user.tab();
  expect(screen.getByRole("button", { name: "Add" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(key).toHaveBeenCalled();
  expect(press).toHaveBeenCalledTimes(1);
});

it("passes combobox state, keyboard navigation and clearing to the input", async () => {
  const user = userEvent.setup();
  const clear = vi.fn();
  const key = vi.fn();

  render(
    <BakaUIProvider>
      <Input
        isClearable
        aria-expanded
        aria-label="Jump"
        autoComplete="off"
        defaultValue="Media"
        role="combobox"
        onClear={clear}
        onKeyDown={key}
      />
    </BakaUIProvider>,
  );
  const input = screen.getByRole("combobox", { name: "Jump" });

  expect(input).toHaveAttribute("aria-expanded", "true");
  expect(input).toHaveAttribute("autocomplete", "off");
  await user.click(input);
  await user.keyboard("{ArrowDown}");
  expect(key).toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /clear/i }));
  expect(clear).toHaveBeenCalledOnce();
  expect(input).toHaveValue("");
});
