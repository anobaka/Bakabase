import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import Modal from "..";

afterEach(cleanup);

it("announces the current summary without reading every control as the dialog description", async () => {
  const show = (description: string) => (
    <Modal defaultVisible disableAnimation footer={false} title="Settings" aria-describedby="summary">
      <p id="summary">{description}</p>
      <button>More columns</button>
    </Modal>
  );
  const view = render(show("Card settings save automatically."));
  const dialog = await screen.findByRole("dialog", { name: "Settings" });
  await waitFor(() => expect(dialog).toHaveAccessibleDescription("Card settings save automatically."));

  view.rerender(show("Save the layout in the editor."));
  expect(dialog).toHaveAccessibleDescription("Save the layout in the editor.");
});
