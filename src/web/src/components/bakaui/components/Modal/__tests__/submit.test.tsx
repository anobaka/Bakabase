import type { ReactNode } from "react";

import { forwardRef } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import Modal from "..";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (s: string) => s }) }));
vi.mock("@heroui/react", () => {
  const content = ({ children }: { children: ReactNode }) => <div>{children}</div>;

  return {
    Modal: forwardRef<HTMLDivElement, { children: ReactNode; isOpen: boolean }>(
      ({ children, isOpen }, ref) => (isOpen ? <div ref={ref}>{children}</div> : null),
    ),
    ModalContent: content,
    ModalBody: content,
    ModalFooter: content,
    ModalHeader: content,
  };
});
vi.mock("@/components/bakaui", () => ({
  Button: forwardRef<HTMLButtonElement, { children: ReactNode; onPress: () => void }>(
    ({ children, onPress }, ref) => (
      <button ref={ref} onClick={onPress}>
        {children}
      </button>
    ),
  ),
  toast: { danger: vi.fn() },
}));
afterEach(cleanup);
it("shows the leading action and only dismisses a multi-step dialog after a completed submit", async () => {
  const submit = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

  render(
    <Modal
      defaultVisible
      keepOpenOnFalse
      footer={{ actions: ["ok"], startContent: <button>view records</button> }}
      onOk={submit}
    >
      impact
    </Modal>,
  );
  expect(screen.getByText("view records")).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByText("Confirm"));
  });
  expect(screen.getByText("impact")).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByText("Confirm"));
  });
  expect(screen.queryByText("impact")).toBeNull();
});
