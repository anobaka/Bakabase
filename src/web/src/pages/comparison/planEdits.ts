import isEqual from "lodash/isEqual";
import type {
  BakabaseServiceModelsViewComparisonPlanViewModel as Plan,
  BakabaseServiceModelsInputComparisonPlanPatchInputModel as Patch,
} from "@/sdk/Api";
import { toFilterGroupInputModel } from "@/components/ResourceFilter/utils/toInputModel";

export type PlanEdits = Partial<
  Pick<Plan, "name" | "search" | "rules" | "threshold" | "preferenceWeights">
>;

const ruleInputs = (rules: Plan["rules"]) => rules.map(({ id, propertyName, ...input }) => input);

const searchInput = (search?: Plan["search"]) => ({
  owner: search?.owner,
  deviceIds: search?.deviceIds?.length ? search.deviceIds : undefined,
  tags: search?.tags?.length ? search.tags : undefined,
  orders: search?.orders?.length ? search.orders : undefined,
  keyword: search?.keyword || undefined,
  page: search?.page ?? 1,
  pageSize: search?.pageSize ?? 100,
  group:
    search?.group && (search.group.filters?.length || search.group.groups?.length)
      ? (toFilterGroupInputModel(search.group) as NonNullable<Patch["search"]>["group"])
      : undefined,
});

const weightsInUse = (weights: Plan["preferenceWeights"]) =>
  weights.filter((w) => w.weight !== 0).sort((a, b) => a.dimension - b.dimension);

/** Send only edited fields: replacing the rules on an unrelated save would allocate new rule IDs. */
export function planPatch(saved: Plan, draft: PlanEdits): Patch {
  const patch: Patch = {};
  if (draft.name !== undefined && draft.name !== saved.name) patch.name = draft.name;
  if (draft.threshold !== undefined && draft.threshold !== saved.threshold)
    patch.threshold = draft.threshold;
  if (
    draft.preferenceWeights &&
    !isEqual(weightsInUse(draft.preferenceWeights), weightsInUse(saved.preferenceWeights))
  )
    patch.preferenceWeights = draft.preferenceWeights;
  if (draft.search && !isEqual(searchInput(draft.search), searchInput(saved.search)))
    patch.search = searchInput(draft.search);
  if (draft.rules && !isEqual(ruleInputs(draft.rules), ruleInputs(saved.rules)))
    patch.rules = ruleInputs(draft.rules);
  return patch;
}

export function dirtyFields(saved: Plan, draft: PlanEdits): PlanEdits {
  const changes = planPatch(saved, draft);
  return Object.fromEntries(Object.entries(draft).filter(([key]) => key in changes));
}

/** An edit made while a save was in flight belongs to the next save. */
export function afterSave(current: PlanEdits, submitted: PlanEdits): PlanEdits {
  const next = { ...current };
  for (const key of Object.keys(submitted) as (keyof PlanEdits)[])
    if (isEqual(current[key], submitted[key])) delete next[key];
  return next;
}

export function validWeights(weights: Plan["preferenceWeights"]) {
  return (
    weights.every((w) => Number.isInteger(w.weight) && w.weight >= 0 && w.weight <= 100) &&
    weights.some((w) => w.weight > 0)
  );
}
