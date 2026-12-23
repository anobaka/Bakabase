import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ImageStage from "./ImageStage";
import FilmstripBar from "./FilmstripBar";
import { ImageDecodeCache } from "../imageCache";

import { IwFsType } from "@/sdk/constants";

vi.mock("@/components/bakaui", () => ({ Spinner: () => <span data-testid="spinner" /> }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const makeEntry = (path: string) => ({
  path,
  playPath: path,
  name: path.split("/").pop() || path,
  meaningfulName: path.split("/").pop() || path,
  type: IwFsType.Unknown,
  passwordsForDecompressing: [],
});

beforeEach(() => {
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    cb(performance.now());

    return 1;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ImageStage zero-flicker transitions and GPU zoom", () => {
  it("keeps the previous image visible while the next image loads and swaps instantly on cache hit", () => {
    const cache = new ImageDecodeCache(8, 2);
    const onLoadSuccess = vi.fn();
    const onLoadStart = vi.fn();
    const onLoadError = vi.fn();

    const { container, rerender } = render(
      <ImageStage
        attempt={0}
        cache={cache}
        canGoNext={true}
        canGoPrevious={false}
        entry={makeEntry("/album/01.jpg")}
        sourceUrl="/file/play?fullname=%2Falbum%2F01.jpg"
        wheelMode="zoom"
        onLoadError={onLoadError}
        onLoadStart={onLoadStart}
        onLoadSuccess={onLoadSuccess}
        onNextEntry={vi.fn()}
        onPrevEntry={vi.fn()}
      />,
    );

    const firstImg = container.querySelector("img.image-stage-active") as HTMLImageElement;

    Object.defineProperty(firstImg, "naturalWidth", { value: 2000, configurable: true });
    Object.defineProperty(firstImg, "naturalHeight", { value: 1600, configurable: true });
    fireEvent.load(firstImg);
    expect(onLoadSuccess).toHaveBeenCalledWith({ width: 2000, height: 1600 });

    // Switch to page 2 (cold miss): page 1 remains visible underneath so the stage never flashes black.
    rerender(
      <ImageStage
        attempt={0}
        cache={cache}
        canGoNext={true}
        canGoPrevious={true}
        entry={makeEntry("/album/02.jpg")}
        sourceUrl="/file/play?fullname=%2Falbum%2F02.jpg"
        wheelMode="zoom"
        onLoadError={onLoadError}
        onLoadStart={onLoadStart}
        onLoadSuccess={onLoadSuccess}
        onNextEntry={vi.fn()}
        onPrevEntry={vi.fn()}
      />,
    );

    const prevLayer = container.querySelector("img.image-stage-previous");

    expect(prevLayer).toBeInTheDocument();
    expect(prevLayer).toHaveAttribute("src", "/file/play?fullname=%2Falbum%2F01.jpg");
    expect(container.querySelector("img.image-stage-active")).toHaveAttribute(
      "src",
      "/file/play?fullname=%2Falbum%2F02.jpg",
    );

    // Finish loading page 2 -> previous layer clears.
    const secondImg = container.querySelector("img.image-stage-active") as HTMLImageElement;

    Object.defineProperty(secondImg, "naturalWidth", { value: 1800, configurable: true });
    Object.defineProperty(secondImg, "naturalHeight", { value: 1200, configurable: true });
    fireEvent.load(secondImg);
    expect(container.querySelector("img.image-stage-previous")).not.toBeInTheDocument();

    // Go back to page 1 (warm cache hit): ready immediately with zero pending state or previous layer!
    onLoadStart.mockClear();
    rerender(
      <ImageStage
        attempt={0}
        cache={cache}
        canGoNext={true}
        canGoPrevious={false}
        entry={makeEntry("/album/01.jpg")}
        sourceUrl="/file/play?fullname=%2Falbum%2F01.jpg"
        wheelMode="zoom"
        onLoadError={onLoadError}
        onLoadStart={onLoadStart}
        onLoadSuccess={onLoadSuccess}
        onNextEntry={vi.fn()}
        onPrevEntry={vi.fn()}
      />,
    );

    expect(onLoadStart).not.toHaveBeenCalled();
    expect(container.querySelector("img.image-stage-previous")).not.toBeInTheDocument();
    expect(container.querySelector("img.image-stage-active")).toHaveClass("is-ready");
  });

  it("zooms around cursor on wheel in zoom mode and switches images on wheel in navigate mode", () => {
    const cache = new ImageDecodeCache(8, 2);
    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onViewStateChange = vi.fn();

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 800,
      width: 1000,
      height: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const { container, rerender } = render(
      <ImageStage
        attempt={0}
        cache={cache}
        canGoNext={true}
        canGoPrevious={true}
        entry={makeEntry("/album/01.jpg")}
        sourceUrl="/file/play?fullname=%2Falbum%2F01.jpg"
        wheelMode="zoom"
        onLoadError={vi.fn()}
        onLoadStart={vi.fn()}
        onLoadSuccess={vi.fn()}
        onNextEntry={onNext}
        onPrevEntry={onPrev}
        onViewStateChange={onViewStateChange}
      />,
    );

    const img = container.querySelector("img.image-stage-active") as HTMLImageElement;

    Object.defineProperty(img, "naturalWidth", { value: 2000, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: 1600, configurable: true });
    fireEvent.load(img);

    const stage = container.querySelector('[data-image-stage="true"]')!;
    const initialScale = onViewStateChange.mock.calls.at(-1)?.[0]?.scale ?? 0.5;

    // Wheel up zooms in without navigating.
    fireEvent(
      stage,
      new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -120, clientX: 600, clientY: 400 }),
    );
    const zoomedScale = onViewStateChange.mock.calls.at(-1)?.[0]?.scale;

    expect(zoomedScale).toBeGreaterThan(initialScale);
    expect(onNext).not.toHaveBeenCalled();

    // Switch to navigate mode: wheel down switches to next image!
    rerender(
      <ImageStage
        attempt={0}
        cache={cache}
        canGoNext={true}
        canGoPrevious={true}
        entry={makeEntry("/album/01.jpg")}
        sourceUrl="/file/play?fullname=%2Falbum%2F01.jpg"
        wheelMode="navigate"
        onLoadError={vi.fn()}
        onLoadStart={vi.fn()}
        onLoadSuccess={vi.fn()}
        onNextEntry={onNext}
        onPrevEntry={onPrev}
        onViewStateChange={onViewStateChange}
      />,
    );
    fireEvent(stage, new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 }));
    expect(onNext).toHaveBeenCalledOnce();
  });

  it("defers filmstrip thumbnail image requests until canLoadThumbnails is true", () => {
    const entries = [makeEntry("/album/01.jpg"), makeEntry("/album/02.jpg"), makeEntry("/album/03.jpg")];
    const onSelect = vi.fn();
    const { container, rerender } = render(
      <FilmstripBar
        activeIndex={0}
        canLoadThumbnails={false}
        entries={entries}
        onSelectIndex={onSelect}
      />,
    );

    expect(container.querySelectorAll("img")).toHaveLength(0);

    rerender(
      <FilmstripBar
        activeIndex={0}
        canLoadThumbnails={true}
        entries={entries}
        onSelectIndex={onSelect}
      />,
    );
    const imgs = container.querySelectorAll("img");

    expect(imgs.length).toBe(3);
    expect(imgs[0]).toHaveAttribute("src", "/tool/thumbnail?path=%2Falbum%2F01.jpg&w=128&h=128");

    fireEvent.click(screen.getByRole("button", { name: "02.jpg" }));
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("delays showing the loading spinner on cold loads so fast local images do not flash", () => {
    vi.useFakeTimers();
    const cache = new ImageDecodeCache(8, 2);

    render(
      <ImageStage
        attempt={0}
        cache={cache}
        canGoNext={false}
        canGoPrevious={false}
        entry={makeEntry("/album/slow.jpg")}
        sourceUrl="/file/play?fullname=%2Falbum%2Fslow.jpg"
        wheelMode="zoom"
        onLoadError={vi.fn()}
        onLoadStart={vi.fn()}
        onLoadSuccess={vi.fn()}
        onNextEntry={vi.fn()}
        onPrevEntry={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByTestId("spinner")).toBeInTheDocument();
  });
});
