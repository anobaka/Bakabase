import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import ChatPanel from "../ChatPanel";

import ToolConfigPanel from "./ToolConfigPanel";
import { ChatStreamEventType } from "./types";

import ChatView from ".";

const chat = vi.hoisted(() => ({
  getChatConversations: vi.fn(async () => ({ data: [{ id: 7, title: "Saved conversation" }] })),
  getChatMessages: vi.fn(async () => ({ data: [{ id: 1, role: "user", content: "Question" }] })),
  createChatConversation: vi.fn(async () => ({ data: { id: 8 } })),
  deleteChatConversation: vi.fn(async (_id: number) => ({})),
  getChatTools: vi.fn(async () => ({
    data: [{ name: "ListFiles", isReadOnly: true, isEnabled: true }],
  })),
  setChatToolEnabled: vi.fn(),
}));
const send = vi.hoisted(() => vi.fn());
const configured = vi.hoisted(() => vi.fn(() => true));

vi.mock("@/sdk/BApi", () => ({ default: { chat } }));
vi.mock("./sseHelper", () => ({ sendChatMessageSSE: send }));
vi.mock("@/hooks/useAiFeatureConfigured", () => ({
  default: () => ({ isConfigured: configured(), isLoading: false }),
}));
vi.mock("@/components/AiFeatureConfigShortcut", () => ({
  default: () => <span>Set up model</span>,
}));
vi.mock("@/components/Resource", () => ({ default: () => null }));
vi.mock("@/components/bakaui", async () => ({
  Popover: (await import("@/components/bakaui/components/Popover")).default,
  Divider: (await import("@heroui/react")).Divider,
  Tooltip: (await import("@heroui/react")).Tooltip,
}));

afterEach(() => {
  cleanup();
  configured.mockReturnValue(true);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("accepts spaces in floating chat and sends only on a non-composing Enter", async () => {
  const user = userEvent.setup();

  send.mockImplementation((_id, _text, push) => {
    push({ type: ChatStreamEventType.TextDelta, text: "Received" });
    push({ type: ChatStreamEventType.Done });

    return new AbortController();
  });
  render(<ChatPanel visible dockedEdge="right" position={{ x: 700, y: 250 }} onClose={vi.fn()} />);
  const field = screen.getByRole("textbox");

  await user.type(field, "two words");
  expect(field).toHaveValue("two words");
  fireEvent.keyDown(field, { key: "Enter", isComposing: true });
  await user.keyboard("{Shift>}{Enter}{/Shift}");
  expect(chat.createChatConversation).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Received")).toBeVisible();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(8, "two words", expect.any(Function), expect.any(Function));
  await waitFor(() => expect(field).toBeEnabled());
});

it("keeps the model setup entry visible when chat is not configured and resizes inside a phone", async () => {
  configured.mockReturnValue(false);
  render(<ChatPanel visible dockedEdge="bottom" position={{ x: 650, y: 700 }} onClose={vi.fn()} />);
  expect(await screen.findByText("Set up model")).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  vi.stubGlobal("innerWidth", 320);
  vi.stubGlobal("innerHeight", 360);
  fireEvent(window, new Event("resize"));
  expect(screen.getByRole("dialog")).toHaveStyle({
    width: "304px",
    height: "344px",
    left: "8px",
    top: "8px",
  });
});

it("keeps keyboard conversation selection and delete as separate actions", async () => {
  const user = userEvent.setup();

  render(<ChatView mode="page" />);
  const saved = await screen.findByRole("button", { name: "Saved conversation" });

  act(() => saved.focus());
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Question")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "bakaChat.newConversation.label" }));
  expect(screen.queryByText("Question")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /bakaChat.deleteConversation.tooltip/ }));
  expect(chat.deleteChatConversation).toHaveBeenCalledWith(7);
  expect(chat.getChatMessages).toHaveBeenCalledTimes(1);
  expect(saved).not.toBeInTheDocument();
});

it("labels tool switches and restores their state after an unsuccessful change", async () => {
  const user = userEvent.setup();

  chat.setChatToolEnabled.mockRejectedValueOnce(new Error("offline"));
  render(<ToolConfigPanel compact />);
  const control = await screen.findByRole("switch", {
    name: "bakaChat.tools.registry.ListFiles.name",
  });

  expect(control).toBeChecked();
  act(() => control.focus());
  await user.keyboard(" ");
  expect(chat.setChatToolEnabled).toHaveBeenCalledWith("ListFiles", { isEnabled: false });
  await waitFor(() => expect(control).toBeChecked());
});
