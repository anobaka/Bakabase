"use client";

import type { DragEndEvent } from "@dnd-kit/core";
import type { EditablePlaylistItem, PlaylistResource } from "../../utils";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";

import SortablePlaylistItem from "./SortablePlaylistItem";

type Props = {
  items: EditablePlaylistItem[];
  resources: Record<number, PlaylistResource>;
  onReorder: (nextItems: EditablePlaylistItem[]) => void;
  onRemove: (uid: string) => void;
};

export default function SortablePlaylistItemList({ items, resources, onReorder, onRemove }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i._uid === active.id);
    const newIndex = items.findIndex((i) => i._uid === over.id);

    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(items, oldIndex, newIndex));
  };

  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    onReorder(arrayMove(items, index, index - 1));
  };

  const handleMoveDown = (index: number) => {
    if (index >= items.length - 1) return;
    onReorder(arrayMove(items, index, index + 1));
  };

  return (
    <DndContext collisionDetection={closestCenter} sensors={sensors} onDragEnd={handleDragEnd}>
      <SortableContext
        items={items.map((item) => item._uid)}
        strategy={verticalListSortingStrategy}
      >
        <div className="divide-y divide-default-200/70">
          {items.map((item, index) => (
            <SortablePlaylistItem
              key={item._uid}
              index={index}
              item={item}
              resource={item.resourceId != null ? resources[item.resourceId] : undefined}
              total={items.length}
              onMoveDown={handleMoveDown}
              onMoveUp={handleMoveUp}
              onRemove={onRemove}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
