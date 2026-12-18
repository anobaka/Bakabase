import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { Button, Checkbox, Chip, Input, Progress, RadioGroup, Switch } from "./base";
import { BakaUIProvider } from "./provider";

afterEach(cleanup);

it("forwards the real button, handles keyboard presses once and blocks disabled and pending actions", async () => {
  const user = userEvent.setup();
  const ref = createRef<HTMLButtonElement>();
  const onPress = vi.fn();

  render(
    <BakaUIProvider>
      <Button ref={ref} intent="primary" onPress={onPress}>
        Save
      </Button>
      <Button isDisabled onPress={onPress}>
        Unavailable
      </Button>
      <Button isLoading onPress={onPress}>
        Saving
      </Button>
    </BakaUIProvider>,
  );
  const button = screen.getByRole("button", { name: "Save" });

  expect(ref.current).toBe(button);
  expect(button).toHaveAttribute("type", "button");
  await user.tab();
  expect(button).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(onPress).toHaveBeenCalledTimes(1);
  await user.click(button);
  const busy = screen.getByRole("button", { name: "Saving" });

  expect(busy).toHaveAttribute("aria-busy", "true");
  await user.click(busy);
  await user.click(screen.getByRole("button", { name: "Unavailable" }));
  expect(onPress).toHaveBeenCalledTimes(2);
});

it("keeps the external input label, ref and validation message associated while typing", async () => {
  const user = userEvent.setup();
  const ref = createRef<HTMLInputElement>();

  function Case() {
    const [value, setValue] = useState("");

    return (
      <Input
        ref={ref}
        errorMessage={value ? undefined : "Enter a name"}
        label="Name"
        placeholder="Film"
        startContent={<span aria-hidden>#</span>}
        value={value}
        onValueChange={setValue}
      />
    );
  }
  render(
    <BakaUIProvider>
      <Case />
    </BakaUIProvider>,
  );
  const field = screen.getByRole("textbox", { name: "Name" });

  expect(ref.current).toBe(field);
  expect(field).toBeInvalid();
  expect(field).toHaveAccessibleDescription(/Enter a name/);
  await user.type(field, "Sky");
  expect(field).toHaveValue("Sky");
  expect(field).toBeValid();
  expect(screen.queryByText("Enter a name")).toBeNull();
});

it("clears a controlled search by click and Escape without losing focus", async () => {
  const user = userEvent.setup();

  function Search() {
    const [value, setValue] = useState("backup");

    return <Input isClearable aria-label="Search" value={value} onValueChange={setValue} />;
  }

  render(
    <BakaUIProvider>
      <Search />
    </BakaUIProvider>,
  );
  const field = screen.getByRole("textbox", { name: "Search" });

  await user.click(screen.getByRole("button", { name: /clear/i }));
  expect(field).toHaveValue("");
  expect(field).toHaveFocus();
  await user.type(field, "network");
  await user.keyboard("{Escape}");
  expect(field).toHaveValue("");
  expect(field).toHaveFocus();
});

it("routes keyboard changes separately to a controlled checkbox and switch", async () => {
  const user = userEvent.setup();

  const ref = createRef<HTMLInputElement>();

  function Case() {
    const [selected, setSelected] = useState(false);
    const [enabled, setEnabled] = useState(true);

    return (
      <>
        <Checkbox ref={ref} isSelected={selected} onValueChange={setSelected}>
          Include
        </Checkbox>
        <Switch isSelected={enabled} onValueChange={setEnabled}>
          Sync
        </Switch>
      </>
    );
  }
  render(
    <BakaUIProvider>
      <Case />
    </BakaUIProvider>,
  );
  const checkbox = screen.getByRole("checkbox", { name: "Include" });
  const toggle = screen.getByRole("switch", { name: "Sync" });

  expect(ref.current).toBe(checkbox);
  await user.tab();
  expect(checkbox).toHaveFocus();
  await user.keyboard(" ");
  expect(checkbox).toBeChecked();
  expect(toggle).toBeChecked();
  await user.tab();
  expect(toggle).toHaveFocus();
  await user.keyboard(" ");
  expect(toggle).not.toBeChecked();
  expect(checkbox).toBeChecked();
});

it("keeps a named radio group mutually exclusive and skips disabled choices", async () => {
  const user = userEvent.setup();

  function Case() {
    const [value, setValue] = useState("first");

    return (
      <RadioGroup
        label="Order"
        options={[
          { label: "First", value: "first" },
          { label: "Unavailable", value: "blocked", disabled: true },
          { label: "Last", value: "last" },
        ]}
        value={value}
        onValueChange={setValue}
      />
    );
  }
  render(
    <BakaUIProvider>
      <Case />
    </BakaUIProvider>,
  );
  expect(screen.getByRole("radiogroup", { name: "Order" })).toBeVisible();
  const first = screen.getByRole("radio", { name: "First" });
  const last = screen.getByRole("radio", { name: "Last" });

  await user.tab();
  expect(first).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(last).toBeChecked();
  expect(first).not.toBeChecked();
  expect(last).toHaveFocus();
});

it("announces zero and completed progress while keeping the chip a passive label", () => {
  const view = (value: number) => (
    <BakaUIProvider>
      <Progress aria-label="Playback" value={value} />
      <Chip tone="success">Synced</Chip>
    </BakaUIProvider>
  );
  const { rerender } = render(view(0));
  const meter = screen.getByRole("progressbar", { name: "Playback" });

  expect(meter).toHaveAttribute("aria-valuenow", "0");
  rerender(view(100));
  expect(meter).toHaveAttribute("aria-valuenow", "100");
  expect(screen.getByText("Synced")).toHaveAttribute("data-bk-tone", "success");
  expect(screen.queryByRole("button")).toBeNull();
});

it("isolates sibling density and language settings and releases portal hosts on unmount", () => {
  const before = document.documentElement.className;
  const { container, unmount } = render(
    <>
      <BakaUIProvider density="compact" locale="cn" theme="dark">
        One
      </BakaUIProvider>
      <BakaUIProvider density="comfortable" locale="en" theme="light">
        Two
      </BakaUIProvider>
    </>,
  );
  const hosts = container.querySelectorAll("[data-bk-portal]");

  expect(hosts).toHaveLength(2);
  expect(hosts[0].closest("[data-bk-theme=dark][data-bk-density=compact]")).toHaveAttribute(
    "lang",
    "zh-CN",
  );
  expect(hosts[1].closest("[data-bk-theme=light][data-bk-density=comfortable]")).toHaveAttribute(
    "lang",
    "en-US",
  );
  expect(document.documentElement.className).toBe(before);
  unmount();
  for (const host of hosts) expect(host).not.toBeInTheDocument();
});

it("passes numeric bounds and decimal steps through without coercing the edited string", async () => {
  const user = userEvent.setup();
  const update = vi.fn();

  render(
    <BakaUIProvider>
      <Input label="Temperature" max={2} min={0} step={0.1} type="number" onValueChange={update} />
    </BakaUIProvider>,
  );
  const input = screen.getByRole("spinbutton", { name: "Temperature" });

  expect(input).toHaveAttribute("min", "0");
  expect(input).toHaveAttribute("max", "2");
  expect(input).toHaveAttribute("step", "0.1");
  await user.type(input, "1.5");
  expect(update).toHaveBeenLastCalledWith("1.5");
});
