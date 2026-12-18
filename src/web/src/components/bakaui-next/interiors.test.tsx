import { useState } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import {
  BakaUIProvider,
  Button,
  Drawer,
  Input,
  PageHeader,
  SegmentedControl,
  Select,
  Textarea,
} from ".";

afterEach(cleanup);

it("keeps the heading accessible independently of the section name and help action", () => {
  render(
    <BakaUIProvider>
      <PageHeader eyebrow="Devices" icon="devices" title="Sync" titleEnd={<Button>Help</Button>} />
    </BakaUIProvider>,
  );
  expect(screen.getByRole("heading", { name: "Sync" })).toBeVisible();
  expect(screen.getByText("Devices")).toBeVisible();
  expect(screen.getByRole("button", { name: "Help" })).toBeVisible();
});

it("keeps text, multiline input, length limits and validation in the field", async () => {
  const user = userEvent.setup();
  const blur = vi.fn();
  const update = vi.fn();

  render(
    <BakaUIProvider>
      <Input label="Name" maxLength={3} onBlur={blur} />
      <Textarea
        label="Notes"
        minRows={2}
        maxLength={8}
        errorMessage="Invalid note"
        onValueChange={update}
      />
    </BakaUIProvider>,
  );
  const name = screen.getByRole("textbox", { name: "Name" });
  const notes = screen.getByRole("textbox", { name: "Notes" });

  await user.type(name, "Long");
  expect(name).toHaveValue("Lon");
  await user.type(notes, "1{Enter}2");
  expect(blur).toHaveBeenCalledOnce();
  expect(notes).toHaveValue("1\n2");
  expect(notes).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText("Invalid note")).toBeVisible();
  expect(update).toHaveBeenLastCalledWith("1\n2");
});

it("retains option types and pressed state when controlled from the keyboard", async () => {
  function Choice() {
    const [value, setValue] = useState(false);
    return (
      <SegmentedControl
        label="Mode"
        options={[
          { value: false, label: "Ask" },
          { value: true, label: "First" },
        ]}
        value={value}
        onValueChange={setValue}
      />
    );
  }
  const user = userEvent.setup();

  render(
    <BakaUIProvider>
      <Choice />
    </BakaUIProvider>,
  );
  const group = screen.getByRole("group", { name: "Mode" });

  await user.tab();
  await user.tab();
  await user.keyboard("{Enter}");
  expect(within(group).getByRole("button", { name: "First", pressed: true })).toBeVisible();
  expect(within(group).getByRole("button", { name: "Ask", pressed: false })).toBeVisible();
});

it("keeps a nested selector in the active drawer, then dismisses one layer at a time", async () => {
  const close = vi.fn();
  const user = userEvent.setup();

  render(
    <BakaUIProvider>
      <Drawer isOpen title="History" onClose={close}>
        <Select
          isRequired
          description="Choose a type"
          label="Type"
          value="a"
          onValueChange={vi.fn()}
          options={[
            { value: "a", label: "Videos" },
            { value: "b", label: "Books" },
          ]}
        />
      </Drawer>
    </BakaUIProvider>,
  );
  const dialog = await screen.findByRole("dialog");
  const trigger = dialog.querySelector<HTMLButtonElement>(".bk-select-trigger")!;

  await waitFor(() => expect(trigger).toBeEnabled());
  await user.click(trigger);
  expect(await within(dialog).findByRole("option", { name: "Books" })).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(close).not.toHaveBeenCalled();
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await user.tab();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});
