"use client";

import type { Entry, EntryError } from "@/core/models/FileExplorer/Entry";

import { LoadingOutlined, WarningOutlined } from "@ant-design/icons";
import { FiChevronRight } from "react-icons/fi";
import React, { useCallback } from "react";

import OperationButton from "../OperationButton";

import { EntryStatus } from "@/core/models/FileExplorer/Entry";
import { Chip, Tooltip } from "@/components/bakaui";

type Props = {
  loading: boolean;
  entry: Entry;
  expandable?: boolean;
};
const LeftIcon = ({ loading, entry, expandable }: Props) => {
  const renderInner = useCallback(() => {
    if (loading) {
      return <LoadingOutlined className="text-base animate-spin" />;
    } else {
      switch (entry.status) {
        case EntryStatus.Default:
          if (expandable && entry.expandable) {
            return (
              <OperationButton
                isIconOnly
                aria-label={entry.name}
                className="entry-disclosure"
                onDoubleClick={event => event.stopPropagation()}
                aria-expanded={entry.expanded}
                onClick={() => {
                  if (entry.expanded) {
                    entry.ref?.collapse();
                  } else {
                    entry.ref?.expand();
                  }
                }}
              >
                <FiChevronRight
                  aria-hidden
                  size={16}
                  strokeWidth={2.4}
                  className={`motion-safe:transition-transform motion-safe:duration-150 ${
                    entry.expanded ? "rotate-90" : "rotate-0"
                  }`}
                />
              </OperationButton>
            );
          }
          break;
        case EntryStatus.Loading:
          break;
        case EntryStatus.Error:
          return (
            <Tooltip
              content={
                <ul className="text-danger">
                  {(Object.keys(entry.errors) as unknown as EntryError[]).map((e) => {
                    return <li key={e}>{entry.errors[e]}</li>;
                  })}
                </ul>
              }
            >
              <Chip color={"danger"} size={"sm"} variant={"light"}>
                <WarningOutlined className="text-base" />
              </Chip>
            </Tooltip>
          );
      }
    }

    return null;
  }, [entry, entry.expanded, entry.status, loading, expandable]);

  return (
    <div className="flex h-7 w-[26px] shrink-0 items-center justify-center">
      {renderInner()}
    </div>
  );
};

LeftIcon.displayName = "LeftIcon";

export default LeftIcon;
