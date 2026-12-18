import { createRef } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import Modal from "..";

afterEach(cleanup);

it("preserves footer refs, validation and deferred confirmation with Next actions", async () => {
  const user = userEvent.setup();
  const ref = createRef<HTMLButtonElement>();
  const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const close = vi.fn();
  const dialog = (disabled: boolean) => (
    <Modal
      defaultVisible
      disableAnimation
      keepOpenOnFalse
      useNextActions
      footer={{
        actions: ["ok", "cancel"],
        okProps: { children: "Save card", ref },
        cancelProps: { children: "Cancel edit" },
      }}
      okProps={{ isDisabled: disabled }}
      title="Editor"
      onClose={close}
      onOk={save}
    />
  );
  const view = render(dialog(true));
  const button = await screen.findByRole("button", { name: "Save card" });

  expect(ref.current).toBe(button);
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute("data-bk-intent", "primary");
  expect(screen.getByRole("button", { name: "Cancel edit" })).toHaveAttribute(
    "data-bk-intent",
    "ghost",
  );
  view.rerender(dialog(false));
  await user.click(button);
  expect(save).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  await user.click(button);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});

it("keeps destructive intent on opt-in dialogs and honors a custom footer action", async () => {
  const user = userEvent.setup();
  const cancel = vi.fn();

  render(
    <Modal
      defaultVisible
      disableAnimation
      useNextActions
      footer={{
        actions: ["ok", "cancel"],
        okProps: { children: "Delete", color: "danger" },
        cancelProps: { children: "Back", onPress: cancel },
      }}
      title="Delete card"
    />,
  );

  expect(await screen.findByRole("button", { name: "Delete" })).toHaveAttribute(
    "data-bk-intent",
    "danger",
  );
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(cancel).toHaveBeenCalledOnce();
});
