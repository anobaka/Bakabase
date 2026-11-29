import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { UpdateRestartOverlay, useRemoteServerUpdateRestart, useUpdateRestart } from "../index";

import { UpdaterStatus } from "@/sdk/constants";

const mocks = vi.hoisted(() => ({
  restartServer: vi.fn(),
  danger: vi.fn(),
}));

vi.mock("@/sdk/BApi", () => ({
  default: { updater: { restartAndUpdateApp: mocks.restartServer } },
}));
vi.mock("@/components/bakaui", () => ({
  Spinner: () => <span>spinner</span>,
  toast: { danger: mocks.danger },
}));

const Fixture = () => {
  const { restart, restarting } = useUpdateRestart();

  return (
    <>
      <button onClick={() => restart()}>restart</button>
      <span>{restarting ? "in progress" : "idle"}</span>
      <UpdateRestartOverlay />
    </>
  );
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

it("guards duplicate restart clicks and restores the UI after a rejected handoff", async () => {
  let rejectFirst!: (reason: Error) => void;
  let rejectSecond!: (reason: Error) => void;

  mocks.restartServer
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirst = reject;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectSecond = reject;
        }),
    );

  render(<Fixture />);

  fireEvent.click(screen.getByRole("button", { name: "restart" }));
  fireEvent.click(screen.getByRole("button", { name: "restart" }));

  expect(mocks.restartServer).toHaveBeenCalledTimes(1);
  expect(mocks.restartServer).toHaveBeenCalledWith({ showErrorToast: false });
  expect(screen.getByText("in progress")).toBeInTheDocument();
  expect(screen.getByText("appUpdate.restarting.detail")).toBeInTheDocument();

  await act(async () => rejectFirst(new Error("preflight failed at https://private.invalid/feed")));

  expect(screen.getByText("idle")).toBeInTheDocument();
  expect(screen.queryByText("appUpdate.restarting.detail")).not.toBeInTheDocument();
  expect(mocks.danger).toHaveBeenCalledWith({
    title: "appUpdate.restartFailed",
    description: "appUpdate.error.unknown",
  });

  fireEvent.click(screen.getByRole("button", { name: "restart" }));
  expect(mocks.restartServer).toHaveBeenCalledTimes(2);

  await act(async () => rejectSecond(new Error("preflight failed again")));
});

const RemoteFixture = () => {
  const { restart, restarting, timedOut } = useRemoteServerUpdateRestart(
    UpdaterStatus.PendingRestart,
  );

  return (
    <>
      <button onClick={restart}>restart remote</button>
      <span>{restarting ? "waiting for server" : timedOut ? "status unconfirmed" : "idle"}</span>
    </>
  );
};

it.each([Fixture, RemoteFixture])(
  "translates unsuccessful restart responses",
  async (Component) => {
    mocks.restartServer.mockResolvedValueOnce({
      code: 1,
      message: "SSL connection could not be established to https://private.invalid/feed",
    });

    render(<Component />);
    await act(async () => fireEvent.click(screen.getByRole("button")));

    expect(screen.getByText("idle")).toBeInTheDocument();
    expect(mocks.restartServer).toHaveBeenCalledWith({ showErrorToast: false });
    expect(mocks.danger).toHaveBeenCalledExactlyOnceWith({
      title: "appUpdate.restartFailed",
      description: "appUpdate.error.certificate",
    });
  },
);

it("translates a remote restart transport failure", async () => {
  mocks.restartServer.mockRejectedValueOnce(new Error("Connection refused (private.invalid:8080)"));

  render(<RemoteFixture />);
  await act(async () => fireEvent.click(screen.getByRole("button")));

  expect(screen.getByText("idle")).toBeInTheDocument();
  expect(mocks.danger).toHaveBeenCalledExactlyOnceWith({
    title: "appUpdate.restartFailed",
    description: "appUpdate.error.connectivity",
  });
});

it("restores remote restart controls when the server never sends another status", async () => {
  vi.useFakeTimers();
  mocks.restartServer.mockResolvedValue({ code: 0 });

  render(<RemoteFixture />);
  fireEvent.click(screen.getByRole("button", { name: "restart remote" }));

  expect(screen.getByText("waiting for server")).toBeInTheDocument();

  act(() => vi.advanceTimersByTime(179_999));
  expect(screen.getByText("waiting for server")).toBeInTheDocument();

  await act(async () => vi.advanceTimersByTime(1));
  expect(screen.getByText("status unconfirmed")).toBeInTheDocument();
});
