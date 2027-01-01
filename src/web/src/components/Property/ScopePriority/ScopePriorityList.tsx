import type { DragEndEvent } from "@dnd-kit/core";
import type { ReactNode } from "react";
import type { TFunction } from "i18next";

import { useTranslation } from "react-i18next";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AiOutlineArrowDown, AiOutlineArrowUp, AiOutlineHolder } from "react-icons/ai";

import { Button } from "@/components/bakaui";
import { useResourceOwner } from "@/features/management/resourceContext";
import { type PropertyValueScope } from "@/sdk/constants";
import { resolveDynamicScopeLabel } from "@/stores/plugins";

export function scopeLabel(scope: PropertyValueScope, t: TFunction): string {
  return resolveDynamicScopeLabel(scope, t);
}

/** The same custom source number can have different meanings on two servers. */
export function useScopeLabel(t: TFunction) {
  const owner = useResourceOwner();

  return (scope: PropertyValueScope) =>
    resolveDynamicScopeLabel(scope, t, owner && !owner.isLocal ? [] : undefined);
}

type Props = {
  scopes: PropertyValueScope[];
  onChange: (scopes: PropertyValueScope[]) => void;
  isDisabled?: boolean;
  actions?: (scope: PropertyValueScope) => ReactNode;
  inactive?: (scope: PropertyValueScope) => boolean;
};

function ScopeRow({
  scope,
  index,
  count,
  onMove,
  actions,
  inactive,
  isDisabled,
}: {
  scope: PropertyValueScope;
  index: number;
  count: number;
  onMove: (offset: number) => void;
  actions?: ReactNode;
  inactive?: boolean;
  isDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: scope,
    disabled: isDisabled,
  });
  const scopeName = useScopeLabel(t);
  const label = scopeName(scope);

  return (
    <li
      ref={setNodeRef}
      className="flex items-center gap-1 rounded-lg bg-default-100/60 px-2 py-1.5"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging || inactive ? 0.5 : 1,
      }}
    >
      <button
        {...attributes}
        {...listeners}
        aria-label={t<string>("resourceProfile.scopePriority.reorder", { name: label })}
        className="touch-none rounded p-1 text-default-400 hover:text-foreground focus-visible:outline-primary"
        disabled={isDisabled}
        type="button"
      >
        <AiOutlineHolder className="text-lg" />
      </button>
      <span className="w-5 shrink-0 text-xs tabular-nums text-default-400">{index + 1}</span>
      <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{label}</span>
      <Button
        isIconOnly
        aria-label={t<string>("resourceProfile.scopePriority.moveUp", { name: label })}
        className="h-7 min-w-7 w-7"
        isDisabled={isDisabled || index === 0}
        size="sm"
        variant="light"
        onPress={() => onMove(-1)}
      >
        <AiOutlineArrowUp />
      </Button>
      <Button
        isIconOnly
        aria-label={t<string>("resourceProfile.scopePriority.moveDown", { name: label })}
        className="h-7 min-w-7 w-7"
        isDisabled={isDisabled || index === count - 1}
        size="sm"
        variant="light"
        onPress={() => onMove(1)}
      >
        <AiOutlineArrowDown />
      </Button>
      {actions}
    </li>
  );
}

export default function ScopePriorityList({
  scopes,
  onChange,
  isDisabled,
  actions,
  inactive,
}: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const move = (from: number, to: number) => {
    if (!isDisabled && from >= 0 && to >= 0 && to < scopes.length)
      onChange(arrayMove(scopes, from, to));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id)
      move(
        scopes.indexOf(active.id as PropertyValueScope),
        scopes.indexOf(over.id as PropertyValueScope),
      );
  };

  return (
    <DndContext collisionDetection={closestCenter} sensors={sensors} onDragEnd={onDragEnd}>
      <SortableContext items={scopes} strategy={verticalListSortingStrategy}>
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {scopes.map((scope, index) => (
            <ScopeRow
              key={scope}
              actions={actions?.(scope)}
              count={scopes.length}
              inactive={inactive?.(scope)}
              index={index}
              isDisabled={isDisabled}
              scope={scope}
              onMove={(offset) => move(index, index + offset)}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}
