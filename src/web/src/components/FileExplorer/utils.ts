import type { Entry } from "@/core/models/FileExplorer/Entry";

import { IwFsType } from "@/sdk/constants";

/** Drive roots and passive directory headers are navigation targets, not delete targets. */
export const canDeleteEntry = (entry: Entry): boolean =>
  !!entry.path && !entry.isDrive && !entry.passive && entry.type !== IwFsType.Invalid;

/** Adjacent displayed row, including filtered children of open folders. */
export function adjacentTreeEntry(root: Entry, current: Entry | undefined, previous: boolean): Entry | undefined {
  const lastVisible = (entry: Entry) => {
    let last = entry;
    while (last.expanded && last.filteredChildren.length) last = last.filteredChildren.at(-1)!;
    return last;
  };
  if (!current) {
    const end = root.filteredChildren.at(-1);
    return previous && end ? lastVisible(end) : root.filteredChildren[0];
  }
  if (!previous && current.expanded && current.filteredChildren.length)
    return current.filteredChildren[0];

  let row = current;
  while (row.parent) {
    const parent = row.parent;
    const siblings = parent.filteredChildren;
    const index = siblings.indexOf(row);
    if (index === -1) return root.filteredChildren[0];
    if (previous) return index > 0 ? lastVisible(siblings[index - 1]) : parent === root ? current : parent;
    if (index + 1 < siblings.length) return siblings[index + 1];
    row = parent;
  }
  return current;
}
