"use client";

import type { PaginationProps as HeroUIPaginationProps } from "@heroui/react";

import React, { forwardRef, useEffect, useState } from "react";
import { Pagination as HeroUIPagination } from "@heroui/react";
import { useTranslation } from "react-i18next";
import clsx from "clsx";

import { Button } from "../Button";
import { Input } from "../Input";

export type PaginationProps = HeroUIPaginationProps & {
  /** Render a compact page-number input beside the pagination controls for direct jumping. */
  showQuickJumper?: boolean;
};

const sizeHeightClasses: Record<NonNullable<HeroUIPaginationProps["size"]>, string> = {
  sm: "h-8 min-h-8",
  md: "h-9 min-h-9",
  lg: "h-10 min-h-10",
};

const sizeTextClasses: Record<NonNullable<HeroUIPaginationProps["size"]>, string> = {
  sm: "text-tiny",
  md: "text-small",
  lg: "text-medium",
};

const Pagination = forwardRef<HTMLElement, PaginationProps>((props, ref) => {
  const {
    showQuickJumper,
    className,
    onChange,
    page,
    initialPage,
    total,
    size = "md",
    isDisabled,
    ...rest
  } = props;
  const { t } = useTranslation();
  const isControlled = page !== undefined;
  const [internalPage, setInternalPage] = useState<number>(initialPage ?? 1);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!isControlled && total > 0 && internalPage > total) {
      setInternalPage(total);
    }
  }, [isControlled, internalPage, total]);

  const currentPage = isControlled ? page : internalPage;

  const handlePageChange = (nextPage: number) => {
    if (!isControlled) {
      setInternalPage(nextPage);
    }
    onChange?.(nextPage);
  };

  if (!showQuickJumper || total <= 1) {
    return (
      <HeroUIPagination
        ref={ref}
        className={className}
        initialPage={initialPage}
        isDisabled={isDisabled}
        page={page}
        size={size}
        total={total}
        onChange={onChange}
        {...rest}
      />
    );
  }

  const submitJump = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isDisabled) return;

    const trimmed = draft.trim();

    if (!trimmed) return;

    const parsed = Number.parseInt(trimmed, 10);

    setDraft("");
    if (!Number.isFinite(parsed)) return;

    const clamped = Math.min(Math.max(1, parsed), total);

    if (clamped !== currentPage) {
      handlePageChange(clamped);
    }
  };

  const heightClass = sizeHeightClasses[size];
  const textClass = sizeTextClasses[size];
  const inputWidthClass = total >= 1000 ? "w-16" : "w-14";

  return (
    <div className={clsx("inline-flex flex-wrap items-center gap-2", className)}>
      <HeroUIPagination
        ref={ref}
        isDisabled={isDisabled}
        page={currentPage}
        size={size}
        total={total}
        onChange={handlePageChange}
        {...rest}
      />
      <form className="inline-flex items-center gap-1.5" onSubmit={submitJump}>
        <span className={clsx("text-default-500 whitespace-nowrap select-none", textClass)}>
          {t("common.pagination.jumpTo")}
        </span>
        <Input
          aria-label={t<string>("common.pagination.pageNumber")}
          className={inputWidthClass}
          classNames={{
            input: clsx("text-center tabular-nums", textClass),
            inputWrapper: clsx(heightClass, "px-1.5"),
          }}
          inputMode="numeric"
          isDisabled={isDisabled}
          placeholder={String(currentPage)}
          size={size}
          value={draft}
          variant="flat"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDraft("");
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          onValueChange={(value) => setDraft(value.replace(/[^\d]/g, ""))}
        />
        <Button
          className={clsx(heightClass, textClass, "min-w-0 px-2.5")}
          isDisabled={isDisabled || draft.trim().length === 0}
          size={size}
          type="submit"
          variant="flat"
        >
          {t("common.pagination.go")}
        </Button>
      </form>
    </div>
  );
});

Pagination.displayName = "Pagination";

export default Pagination;
