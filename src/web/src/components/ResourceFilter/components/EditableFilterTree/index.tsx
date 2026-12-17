"use client";

import type { DragEvent, ReactNode } from "react";
import type { SearchFilter, SearchFilterGroup } from "../../models";
import type { FilterLayout } from "../Filter";
import type { TreeItem } from "../../utils/filterTree";

import { Fragment, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiCornerDownRight, FiMoreHorizontal, FiPlus, FiX } from "react-icons/fi";
import { MdDragIndicator } from "react-icons/md";

import CombinatorToggle from "../CombinatorToggle";
import Filter from "../Filter";
import FilterAddPopoverContent from "../FilterAddPopoverContent";
import { GroupCombinator } from "../../models";
import {
  appendItems,
  childrenOf,
  containsGroup,
  moveItem,
  nodeKey,
  removeItem,
  replaceFilter,
  updateGroup,
} from "../../utils/filterTree";

import { Button, Popover } from "@/components/bakaui";

type Props = {
  group: SearchFilterGroup;
  onChange: (group: SearchFilterGroup) => void;
  filterLayout?: FilterLayout;
  externalNewFilterIndex?: number | null;
  onExternalNewFilterConsumed?: () => void;
};

type Destination = { parent: string; before?: string };
type Moving = { item: TreeItem; dragging: boolean };

export default function EditableFilterTree({
  group,
  onChange,
  filterLayout,
  externalNewFilterIndex,
  onExternalNewFilterConsumed,
}: Props) {
  const { t } = useTranslation();
  const root = useRef(group);
  root.current = group;
  const container = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState<Moving>();
  const [over, setOver] = useState<Destination>();
  const [menu, setMenu] = useState<string>();
  const [adding, setAdding] = useState<string>();
  const [newFilter, setNewFilter] = useState<string>();
  const [hoveredCombinatorGroup, setHoveredCombinatorGroup] = useState<string>();
  const externalNewFilter =
    externalNewFilterIndex != null ? group.filters?.[externalNewFilterIndex] : undefined;

  function emit(next: SearchFilterGroup) {
    if (next === root.current) return;
    root.current = next;
    onChange(next);
  }

  function editGroup(parent: string, apply: (g: SearchFilterGroup) => SearchFilterGroup) {
    emit(updateGroup(root.current, parent, apply));
  }

  function finishMove(restoreFocus = true) {
    if (moving && restoreFocus) {
      const id = nodeKey(moving.item.node);
      requestAnimationFrame(() =>
        container.current?.querySelector<HTMLButtonElement>(`[data-move-id="${id}"]`)?.focus(),
      );
    }
    setMoving(undefined);
    setOver(undefined);
  }

  function accept(destination: Destination) {
    if (!moving) return;
    emit(moveItem(root.current, nodeKey(moving.item.node), destination.parent, destination.before));
    finishMove();
  }

  function allows(destination: Destination) {
    return (
      moving &&
      nodeKey(moving.item.node) !== destination.before &&
      (moving.item.kind === "filter" || !containsGroup(moving.item.node, destination.parent))
    );
  }

  function dropHandlers(destination: Destination) {
    return {
      onDragOver: (event: DragEvent) => {
        if (!moving?.dragging || !allows(destination)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        if (destination.parent !== over?.parent || destination.before !== over?.before)
          setOver(destination);
      },
      onDrop: (event: DragEvent) => {
        if (!moving?.dragging || !allows(destination)) return;
        event.preventDefault();
        event.stopPropagation();
        accept(destination);
      },
    };
  }

  function positionButton(parent: string, label: string, before?: string) {
    const destination = { parent, before };
    if (!allows(destination)) return null;
    const highlighted = parent === over?.parent && before === over.before;
    return (
      <Button
        aria-label={label}
        className={`w-full min-w-0 justify-start gap-1 border border-dashed px-1.5 text-[11px]
          ${moving?.dragging ? "h-4 min-h-4" : "h-6 min-h-6"}
          ${highlighted ? "border-primary bg-primary/15 text-primary" : "border-primary/30 text-primary"}`}
        size="sm"
        variant="light"
        {...dropHandlers(destination)}
        onPress={() => accept(destination)}
      >
        <FiCornerDownRight aria-hidden />
        {t("resourceFilter.tree.placeHere")}
      </Button>
    );
  }

  function handle(item: TreeItem, label: string) {
    const id = nodeKey(item.node);
    return (
      <Button
        isIconOnly
        draggable
        aria-label={t("resourceFilter.tree.move", { name: label })}
        className="h-7 w-5 min-w-5 shrink-0 cursor-grab text-default-400 hover:text-primary active:cursor-grabbing"
        data-move-id={id}
        size="sm"
        title={t("resourceFilter.tree.moveHint")}
        variant="light"
        onDragStart={(event) => {
          event.stopPropagation();
          event.dataTransfer.setData("application/x-bakabase-filter", id);
          event.dataTransfer.effectAllowed = "move";
          setOver(undefined);
          setMoving({ item, dragging: true });
        }}
        onDragEnd={() => finishMove(false)}
        onPress={() => {
          setMenu(undefined);
          setAdding(undefined);
          setMoving({ item, dragging: false });
        }}
      >
        <MdDragIndicator aria-hidden className="text-base" />
      </Button>
    );
  }

  function actions(
    id: string,
    disabled: boolean,
    toggleDisabled: () => void,
    remove?: () => void,
    isGroup = false,
  ) {
    return (
      <Popover
        isOpen={menu === id}
        placement="bottom-end"
        trigger={
          <Button
            isIconOnly
            aria-label={t(
              isGroup ? "resourceFilter.group.actions" : "resourceFilter.tree.conditionActions",
            )}
            className="bk-filter-menu h-7 w-7 min-w-7 text-default-500"
            size="sm"
            variant="light"
          >
            <FiMoreHorizontal aria-hidden />
          </Button>
        }
        onOpenChange={(open) => setMenu(open ? id : undefined)}
      >
        <div className="flex flex-col items-stretch gap-1 p-1">
          <Button
            size="sm"
            variant="light"
            onPress={() => {
              setMenu(undefined);
              toggleDisabled();
            }}
          >
            {t(
              isGroup
                ? disabled
                  ? "resourceFilter.group.enable"
                  : "resourceFilter.group.disable"
                : disabled
                  ? "resourceFilter.condition.enable"
                  : "resourceFilter.condition.disable",
            )}
          </Button>
          {remove && (
            <Button
              color="danger"
              size="sm"
              variant="light"
              onPress={() => {
                setMenu(undefined);
                remove();
              }}
            >
              {t(isGroup ? "resourceFilter.group.remove" : "resourceFilter.condition.remove")}
            </Button>
          )}
        </div>
      </Popover>
    );
  }

  function addTo(id: string, items: TreeItem[]) {
    editGroup(id, (parent) => appendItems(parent, items));
  }

  function renderGroup(branch: SearchFilterGroup, path: string, parent?: string): ReactNode {
    const id = nodeKey(branch);
    const label = path
      ? t<string>("resourceFilter.tree.groupNumber", { number: path })
      : t("resourceFilter.tree.root");
    const groupItem = { kind: "group", node: branch } as const;
    const children = childrenOf(branch);
    const and = branch.combinator !== GroupCombinator.Or;
    const hasMultiple = children.length >= 2;
    const logic = t(and ? "resourceFilter.group.matchAll" : "resourceFilter.group.matchAny");
    const showHeader = Boolean(parent) || branch.disabled;
    const toggleGroupCombinator = () =>
      editGroup(id, (g) => ({
        ...g,
        combinator: and ? GroupCombinator.Or : GroupCombinator.And,
      }));
    const nestedBorderClass = !parent
      ? ""
      : hasMultiple
        ? and
          ? "rounded-r-md border-l-2 border-primary/45 bg-default-50/30 pl-2 py-1"
          : "rounded-r-md border-l-2 border-warning/55 bg-default-50/30 pl-2 py-1"
        : "rounded-r-md border-l-2 border-default-300/75 bg-default-50/30 pl-2 py-1";

    return (
      <section
        aria-label={label + " · " + logic}
        className={`min-w-0 ${nestedBorderClass}`}
        data-filter-nested={parent ? (hasMultiple ? (and ? "and" : "or") : "single") : undefined}
      >
        {showHeader && (
          <div
            className="mb-1.5 flex min-w-0 items-center gap-1"
            {...dropHandlers({ parent: id })}
          >
            {parent && handle(groupItem, label)}
            {parent && (
              <span className="truncate text-xs font-medium text-default-500">
                {hasMultiple ? `${t("resourceFilter.group.label")} · ${logic}` : t("resourceFilter.group.label")}
              </span>
            )}
            {branch.disabled && (
              <span className="text-xs text-default-500">
                {t("resourceFilter.condition.disabled")}
              </span>
            )}
            <div className="ml-auto flex shrink-0 items-center">
              {parent && (
                <Popover
                  isOpen={adding === id}
                  placement="bottom-end"
                  trigger={
                    <Button
                      isIconOnly
                      aria-label={t("resourceFilter.group.addCondition")}
                      title={t("resourceFilter.group.addCondition")}
                      className="h-7 w-7 min-w-7"
                      size="sm"
                      variant="light"
                    >
                      <FiPlus aria-hidden />
                    </Button>
                  }
                  onOpenChange={(open) => setAdding(open ? id : undefined)}
                >
                  <FilterAddPopoverContent
                    resourcePanel
                    showRecentFilters
                    showTags={false}
                    onAddFilter={(auto) => {
                      const filter: SearchFilter = { disabled: false };
                      if (auto) setNewFilter(nodeKey(filter));
                      addTo(id, [{ kind: "filter", node: filter }]);
                    }}
                    onAddFilterGroup={() =>
                      addTo(id, [
                        {
                          kind: "group",
                          node: { combinator: GroupCombinator.And, disabled: false },
                        },
                      ])
                    }
                    onSelectFilters={(filters) =>
                      addTo(
                        id,
                        filters.map((f) => ({ kind: "filter", node: { ...f } })),
                      )
                    }
                    onClose={() => setAdding(undefined)}
                  />
                </Popover>
              )}
              {actions(
                id,
                branch.disabled,
                () => editGroup(id, (g) => ({ ...g, disabled: !g.disabled })),
                parent ? () => editGroup(parent, (g) => removeItem(g, id)) : undefined,
                true,
              )}
            </div>
          </div>
        )}
        <div
          className={`flex min-w-0 flex-col ${moving ? "gap-1.5" : ""} ${branch.disabled ? "opacity-60" : ""}`}
        >
          {children.map((item, index) => {
            const number = path ? path + "." + (index + 1) : String(index + 1);
            const childLabel =
              item.kind === "group"
                ? t<string>("resourceFilter.tree.groupNumber", { number })
                : (item.node.property?.name ??
                  t<string>("resourceFilter.tree.conditionNumber", { number }));
            const childId = nodeKey(item.node);
            const isNew =
              newFilter === childId ||
              (externalNewFilter && nodeKey(externalNewFilter) === childId);
            function consume() {
              if (newFilter === childId) setNewFilter(undefined);
              if (externalNewFilter && nodeKey(externalNewFilter) === childId)
                onExternalNewFilterConsumed?.();
            }
            const remove = () => {
              consume();
              editGroup(id, (g) => removeItem(g, childId));
            };
            return (
              <Fragment key={childId}>
                {index > 0 && !moving && (
                  <div
                    className="relative z-10 flex h-3 items-center justify-center"
                    data-combinator-seam={id}
                  >
                    <CombinatorToggle
                      combinator={branch.combinator}
                      isGroupHovered={hoveredCombinatorGroup === id}
                      onHoverChange={(hovered) =>
                        setHoveredCombinatorGroup(hovered ? id : undefined)
                      }
                      onToggle={toggleGroupCombinator}
                    />
                  </div>
                )}
                {positionButton(
                  id,
                  t("resourceFilter.tree.before", { group: label, name: childLabel }),
                  childId,
                )}
                {item.kind === "group" ? (
                  renderGroup(item.node, number, id)
                ) : (
                  <div
                    className="bk-filter-condition relative min-w-0 rounded-lg border border-default-200/60 bg-default-50/60"
                    {...dropHandlers({ parent: id, before: childId })}
                  >
                    <Filter
                      autoTriggerPropertySelector={Boolean(isNew)}
                      filter={item.node}
                      layout={filterLayout}
                      inlineValueEditor
                      removeBackground
                      leadingControl={handle(item, childLabel)}
                      trailingControl={actions(
                        childId,
                        item.node.disabled,
                        () =>
                          editGroup(id, (g) =>
                            replaceFilter(g, childId, {
                              ...item.node,
                              disabled: !item.node.disabled,
                            }),
                          ),
                        remove,
                      )}
                      onCancelNewFilter={isNew ? remove : undefined}
                      onChange={(f) => {
                        consume();
                        editGroup(id, (g) => replaceFilter(g, childId, f));
                      }}
                    />
                  </div>
                )}
              </Fragment>
            );
          })}
          {positionButton(id, t("resourceFilter.tree.atEnd", { group: label }))}
          {!children.length && parent && !moving && (
            <span className="px-1 text-xs text-default-500">{t("resourceFilter.tree.empty")}</span>
          )}
        </div>
      </section>
    );
  }

  return (
    <div
      ref={container}
      role="presentation"
      onKeyDown={(event) => {
        if (moving && event.key === "Escape") {
          event.preventDefault();
          finishMove();
        }
      }}
    >
      {moving && (
        <div className="mb-1 flex items-center gap-1 text-xs text-primary" role="status">
          {t("resourceFilter.tree.choosePosition")}
          <Button
            isIconOnly
            aria-label={t("resourceFilter.tree.cancelMove")}
            className="ml-auto h-6 w-6 min-w-6"
            size="sm"
            variant="light"
            onPress={() => finishMove()}
          >
            <FiX aria-hidden />
          </Button>
        </div>
      )}
      {renderGroup(group, "")}
    </div>
  );
}
