import type { SearchFilter, SearchFilterGroup } from "../models";

export type TreeItem =
  | { kind: "filter"; node: SearchFilter }
  | { kind: "group"; node: SearchFilterGroup };

// Keep editing and selection attached to a node when immutable updates replace it.
// IDs are local to the editor and never become part of a saved search.
const keys = new WeakMap<object, string>();
let nextKey = 0;

export function nodeKey(node: object): string {
  let key = keys.get(node);
  if (!key) {
    key = String(++nextKey);
    keys.set(node, key);
  }
  return key;
}

function keepKey<T extends object>(original: T, next: T): T {
  keys.set(next, nodeKey(original));
  return next;
}

export function childrenOf(group: SearchFilterGroup): TreeItem[] {
  const children: TreeItem[] = [
    ...(group.filters ?? []).map((node) => ({ kind: "filter" as const, node })),
    ...(group.groups ?? []).map((node) => ({ kind: "group" as const, node })),
  ];
  // Legacy queries have two ordered lists and no mixed positions: filters came first.
  // New, as yet unpositioned children follow the already ordered children.
  return children.sort((a, b) => (a.node.position ?? Infinity) - (b.node.position ?? Infinity));
}

function withChildren(group: SearchFilterGroup, items: TreeItem[]): SearchFilterGroup {
  const filters: SearchFilter[] = [];
  const groups: SearchFilterGroup[] = [];
  function atPosition<T extends { position?: number }>(node: T, position: number): T {
    return node.position === position ? node : keepKey(node, { ...node, position });
  }
  items.forEach((item, position) => {
    if (item.kind === "filter") filters.push(atPosition(item.node, position));
    else groups.push(atPosition(item.node, position));
  });
  return keepKey(group, { ...group, filters, groups });
}

export function updateGroup(
  root: SearchFilterGroup,
  id: string,
  change: (group: SearchFilterGroup) => SearchFilterGroup,
): SearchFilterGroup {
  if (nodeKey(root) === id) return keepKey(root, change(root));
  let changed = false;
  const groups = root.groups?.map((group) => {
    const next = updateGroup(group, id, change);
    if (group !== next) changed = true;
    return next;
  });
  return changed ? keepKey(root, { ...root, groups }) : root;
}

export function appendItems(group: SearchFilterGroup, items: TreeItem[]) {
  return withChildren(group, [...childrenOf(group), ...items]);
}

export function removeItem(group: SearchFilterGroup, id: string) {
  const items = childrenOf(group);
  const remaining = items.filter((item) => nodeKey(item.node) !== id);
  return items.length === remaining.length ? group : withChildren(group, remaining);
}

export function replaceFilter(group: SearchFilterGroup, id: string, filter: SearchFilter) {
  return {
    ...group,
    filters: group.filters?.map((f) =>
      nodeKey(f) === id ? keepKey(f, { ...filter, position: f.position }) : f,
    ),
  };
}

function findParent(group: SearchFilterGroup, id: string): SearchFilterGroup | undefined {
  if (childrenOf(group).some((item) => nodeKey(item.node) === id)) return group;
  for (const child of group.groups ?? []) {
    const parent = findParent(child, id);
    if (parent) return parent;
  }
}

export function containsGroup(group: SearchFilterGroup, id: string): boolean {
  return nodeKey(group) === id || (group.groups ?? []).some((child) => containsGroup(child, id));
}

/** Move before a sibling or, when before is absent, append to the destination group. */
export function moveItem(
  root: SearchFilterGroup,
  id: string,
  destination: string,
  before?: string,
) {
  const parent = findParent(root, id);
  const moving = parent && childrenOf(parent).find((item) => nodeKey(item.node) === id);
  if (!parent || !moving || before === id || !containsGroup(root, destination)) return root;
  if (moving.kind === "group" && containsGroup(moving.node, destination)) return root;

  const insert = (group: SearchFilterGroup) => {
    const children = childrenOf(group);
    const originalIndex = children.findIndex((item) => nodeKey(item.node) === id);
    const items = children.filter((item) => nodeKey(item.node) !== id);
    const offset =
      before === undefined
        ? items.length
        : items.findIndex((item) => nodeKey(item.node) === before);
    if (offset === -1 || offset === originalIndex) return group;
    items.splice(offset, 0, moving);
    return withChildren(group, items);
  };
  if (nodeKey(parent) === destination) return updateGroup(root, destination, insert);
  const inserted = updateGroup(root, destination, insert);
  return inserted === root
    ? root
    : updateGroup(inserted, nodeKey(parent), (group) => removeItem(group, id));
}
