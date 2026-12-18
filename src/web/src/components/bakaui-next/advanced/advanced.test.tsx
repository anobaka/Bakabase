import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { Button } from "../base";
import { BakaUIProvider } from "../provider";

import { Accordion, Modal, Popover, Select, Tabs, Tooltip } from ".";

afterEach(cleanup);

const albums = [
  { value: "series", label: "Series" },
  { value: "film", label: "Films" },
  { value: "game", label: "Games", disabled: true },
];

it("Escape dismisses only the topmost list without clearing its controlled keys", async () => {
  const user = userEvent.setup();
  const close = vi.fn();
  const change = vi.fn();

  render(
    <BakaUIProvider locale="en">
      <Modal isOpen title="Save" onClose={close}>
        <Select
          clearable
          multiple
          label="Libraries"
          options={albums}
          value={["film", "series"]}
          onValueChange={change}
        />
      </Modal>
    </BakaUIProvider>,
  );
  const dialog = await screen.findByRole("dialog");
  const trigger = within(dialog).getByRole("button", { name: /Libraries/, expanded: false });

  await user.click(trigger);
  const list = await screen.findByRole("listbox");

  expect(dialog.closest("[data-bk-portal]")).toContainElement(list);
  expect(within(list).getByRole("option", { name: "Games" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(change).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: "Clear Libraries" }));
  expect(change).toHaveBeenCalledWith([]);
});

it("keeps a failed confirmation open, allows retry and returns focus to the opener", async () => {
  const user = userEvent.setup();
  const onConfirm = vi
    .fn()
    .mockRejectedValueOnce(new Error("secret backend details"))
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);

  function Case() {
    const [open, setOpen] = useState(false);

    return (
      <BakaUIProvider locale="en">
        <Button onPress={() => setOpen(true)}>Open</Button>
        <Modal
          errorMessage="Try again"
          isOpen={open}
          title="Edit"
          onClose={() => setOpen(false)}
          onConfirm={onConfirm}
        >
          Body
        </Modal>
      </BakaUIProvider>
    );
  }
  render(<Case />);
  const trigger = screen.getByRole("button", { name: "Open" });

  await user.click(trigger);
  const save = await screen.findByRole("button", { name: "Confirm" });

  await user.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(screen.queryByText("secret backend details")).toBeNull();
  await user.click(save);
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(save);
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("keeps popovers and tooltips in the correct theme root", async () => {
  const user = userEvent.setup();

  render(
    <>
      <BakaUIProvider locale="en" theme="light">
        <Popover label="Sort" trigger={<Button>Choose order</Button>}>
          By title
        </Popover>
      </BakaUIProvider>
      <BakaUIProvider locale="en" theme="dark">
        <Tooltip content="Details">
          <Button>Info</Button>
        </Tooltip>
      </BakaUIProvider>
    </>,
  );
  await user.click(screen.getByRole("button", { name: "Choose order" }));
  const popover = await screen.findByRole("dialog");

  expect(popover.closest("[data-bk-theme]")).toHaveAttribute("data-bk-theme", "light");
  await user.keyboard("{Escape}");
  await user.hover(screen.getByRole("button", { name: "Info" }));
  const tip = await screen.findByRole("tooltip");

  expect(tip.closest("[data-bk-theme]")).toHaveAttribute("data-bk-theme", "dark");
});

it("preserves keys with punctuation and skips disabled tabs", async () => {
  const user = userEvent.setup();
  const value = 'title"/100%]';
  const items = [
    { key: "home", label: "Home", content: "Hello" },
    { key: "offline", label: "Offline", content: "Unavailable", disabled: true },
    { key: value, label: "Film", content: "Media" },
  ];
  const change = vi.fn();

  render(
    <BakaUIProvider locale="en">
      <Tabs items={items} label="Library" value="home" onValueChange={change} />
      <Accordion items={items} />
    </BakaUIProvider>,
  );
  await user.click(screen.getByRole("tab", { name: "Home" }));
  await user.keyboard("{ArrowRight}");
  expect(change).toHaveBeenCalledWith(value);
  await user.click(screen.getByRole("button", { name: "Film" }));
  expect(screen.getByRole("button", { name: "Film" })).toHaveAttribute("aria-expanded", "true");
});
