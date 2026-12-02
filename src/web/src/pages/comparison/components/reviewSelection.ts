import type {
  BakabaseModulesComparisonModelsViewComparisonResultGroupViewModel as Group,
  BakabaseServiceModelsViewComparisonPlanViewModel as Plan,
} from "@/sdk/Api";

export type { Group, Plan };
/** Only an explicit checkbox or whole-group choice can include the comparison reference. */
type SelectionOrigin = "manual" | "candidate";

export interface GroupReview {
  keeper: number;
  members: number[];
  selected: Map<number, SelectionOrigin>;
}

export type Reviews = Map<number, GroupReview>;

export function reviewGroup(group: Group, old?: GroupReview): GroupReview | undefined {
  const members = group.members ?? [];
  if (members.length < 2) return;
  const ids = members.map((member) => member.resourceId);
  const keeper =
    old && ids.includes(old.keeper)
      ? old.keeper
      : (members.find((member) => member.isSuggestedPrimary) ?? members[0]).resourceId;
  const selected = new Map<number, SelectionOrigin>();
  if (!group.isHidden && old) {
    for (const id of ids) {
      const origin = old.selected.get(id);
      if (origin && (origin === "manual" || id !== keeper)) selected.set(id, origin);
    }
  }
  return { keeper, members: ids, selected };
}

export function reconcileGroups(
  previous: Reviews,
  groups: Group[],
  missing: number[] = [],
): Reviews {
  const next = new Map(previous);
  const freshGroups = new Set(groups.map((group) => group.id));
  const freshMembers = new Set(
    groups.flatMap((group) => group.members?.map((member) => member.resourceId) ?? []),
  );
  // Runs replace groups and deletion may split them. A member observed in a new
  // group invalidates any choices still attached to its old off-page group.
  for (const [id, review] of previous) {
    if (!freshGroups.has(id) && review.members.some((member) => freshMembers.has(member)))
      next.delete(id);
  }
  for (const groupId of missing) next.delete(groupId);
  for (const group of groups) {
    const review = reviewGroup(group, previous.get(group.id));
    if (review) next.set(group.id, review);
    else next.delete(group.id);
  }
  return next;
}

export function chooseKeeper(previous: Reviews, groupId: number, keeper: number): Reviews {
  const group = previous.get(groupId);
  if (!group?.members.includes(keeper)) return previous;
  const selected = new Map(group.selected);
  if (selected.get(keeper) === "candidate") selected.delete(keeper);
  return new Map(previous).set(groupId, { ...group, keeper, selected });
}

export function updateSelection(
  previous: Reviews,
  groupId: number,
  ids: Iterable<number>,
  checked: boolean,
  origin: SelectionOrigin = "manual",
): Reviews {
  const group = previous.get(groupId);
  if (!group) return previous;
  const selected = new Map(group.selected);
  const members = new Set(group.members);
  for (const id of ids) {
    if (!checked) selected.delete(id);
    else if (
      members.has(id) &&
      (origin === "manual" || (id !== group.keeper && !selected.has(id)))
    ) {
      selected.set(id, origin);
    }
  }
  return new Map(previous).set(groupId, { ...group, selected });
}

export function selectedResourceIds(reviews: Reviews): number[] {
  const selected = new Set<number>();
  for (const group of reviews.values()) {
    for (const id of group.selected.keys()) selected.add(id);
  }
  return [...selected];
}
