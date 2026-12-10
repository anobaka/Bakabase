import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Pagination from "..";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

afterEach(cleanup);

describe("Pagination quick jumper", () => {
  it("omits quick jumper by default and when total pages <= 1", () => {
    const { rerender } = render(<Pagination page={1} total={10} onChange={vi.fn()} />);

    expect(screen.queryByLabelText("common.pagination.pageNumber")).toBeNull();

    rerender(<Pagination showQuickJumper page={1} total={1} onChange={vi.fn()} />);
    expect(screen.queryByLabelText("common.pagination.pageNumber")).toBeNull();
  });

  it("jumps to the entered page on Enter and clears the input", () => {
    const onChange = vi.fn();

    render(<Pagination showQuickJumper page={2} total={20} onChange={onChange} />);

    const input = screen.getByLabelText("common.pagination.pageNumber") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "12" } });
    expect(input.value).toBe("12");

    fireEvent.submit(input.closest("form")!);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(12);
    expect(input.value).toBe("");
  });

  it("jumps when clicking the Go button and strips non-digit characters", () => {
    const onChange = vi.fn();

    render(<Pagination showQuickJumper page={1} total={15} onChange={onChange} />);

    const input = screen.getByLabelText("common.pagination.pageNumber") as HTMLInputElement;
    const goButton = screen.getByRole("button", { name: "common.pagination.go" });

    expect(goButton).toBeDisabled();

    fireEvent.change(input, { target: { value: "a7b" } });
    expect(input.value).toBe("7");
    expect(goButton).not.toBeDisabled();

    fireEvent.click(goButton);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(7);
    expect(input.value).toBe("");
  });

  it("clamps out-of-range page numbers into [1, total]", () => {
    const onChange = vi.fn();

    render(<Pagination showQuickJumper page={5} total={10} onChange={onChange} />);

    const input = screen.getByLabelText("common.pagination.pageNumber") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.submit(input.closest("form")!);
    expect(onChange).toHaveBeenLastCalledWith(1);

    fireEvent.change(input, { target: { value: "999" } });
    fireEvent.submit(input.closest("form")!);
    expect(onChange).toHaveBeenLastCalledWith(10);
  });

  it("skips onChange when jumping to the current page and clears draft on Escape", () => {
    const onChange = vi.fn();

    render(<Pagination showQuickJumper page={4} total={10} onChange={onChange} />);

    const input = screen.getByLabelText("common.pagination.pageNumber") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.submit(input.closest("form")!);
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("");

    fireEvent.change(input, { target: { value: "8" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it("updates active page internally in uncontrolled mode", () => {
    const onChange = vi.fn();

    render(<Pagination showQuickJumper initialPage={1} total={8} onChange={onChange} />);

    const input = screen.getByLabelText("common.pagination.pageNumber") as HTMLInputElement;

    expect(input.placeholder).toBe("1");

    fireEvent.change(input, { target: { value: "6" } });
    fireEvent.submit(input.closest("form")!);

    expect(onChange).toHaveBeenCalledWith(6);
    expect(input.placeholder).toBe("6");
  });

  it("disables quick jumper controls when isDisabled is true", () => {
    const onChange = vi.fn();

    render(<Pagination isDisabled showQuickJumper page={2} total={10} onChange={onChange} />);

    const input = screen.getByLabelText("common.pagination.pageNumber") as HTMLInputElement;
    const goButton = screen.getByRole("button", { name: "common.pagination.go" });

    expect(input).toBeDisabled();
    expect(goButton).toBeDisabled();

    fireEvent.submit(input.closest("form")!);
    expect(onChange).not.toHaveBeenCalled();
  });
});
