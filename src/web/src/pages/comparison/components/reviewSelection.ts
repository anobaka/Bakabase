import type {
  BakabaseModulesComparisonModelsViewComparisonResultGroupViewModel as Group,
  BakabaseServiceModelsViewComparisonPlanViewModel as Plan,
} from "@/sdk/Api";

export type { Group, Plan };

export interface GroupReview {
  keeper: number;
  members: number[];
  selected: Set<number>;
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
  const selected = new Set(
    group.isHidden ? [] : ids.filter((id) => id !== keeper && old?.selected.has(id)),
  );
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
  // group invalidates an older, off-page copy and its obsolete keeper protection.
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
  const selected = new Set(group.selected);
  selected.delete(keeper);
  return new Map(previous).set(groupId, { ...group, keeper, selected });
}

export function updateSelection(
  previous: Reviews,
  groupId: number,
  ids: Iterable<number>,
  checked: boolean,
): Reviews {
  const group = previous.get(groupId);
  if (!group) return previous;
  const selected = new Set(group.selected);
  const members = new Set(group.members);
  for (const id of ids) {
    if (checked && id !== group.keeper && members.has(id)) selected.add(id);
    else selected.delete(id);
  }
  return new Map(previous).set(groupId, { ...group, selected });
}

export function selectedResourceIds(reviews: Reviews): number[] {
  const keepers = new Set(Array.from(reviews.values(), (group) => group.keeper));
  const selected = new Set<number>();
  for (const group of reviews.values()) {
    for (const id of group.selected) if (!keepers.has(id)) selected.add(id);
  }
  return [...selected];
}
