import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, NumberInput } from "@/components/bakaui";
import { ComparisonPreferenceDimension } from "@/sdk/constants";
import type { BakabaseModulesComparisonModelsDomainComparisonPreferenceWeight as Weight } from "@/sdk/Api";

type Props = {
  weights: Weight[];
  onSave: (weights: Weight[]) => Promise<void>;
};

const dimensions = [
  { dimension: ComparisonPreferenceDimension.MetadataCoverage, label: "comparison.preference.metadata" },
  { dimension: ComparisonPreferenceDimension.Size, label: "comparison.preference.size" },
];

export default function PreferenceWeights({ weights, onSave }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(() => dimensions.map(({ dimension }) => ({
    dimension, weight: weights.find(w => w.dimension === dimension)?.weight ?? 0,
  })));
  const [saving, setSaving] = useState(false);
  const valid = draft.every(w => Number.isInteger(w.weight) && w.weight >= 0 && w.weight <= 100)
    && draft.some(w => w.weight > 0);
  const dirty = draft.some(w => w.weight !== (weights.find(v => v.dimension === w.dimension)?.weight ?? 0));
  const save = async () => {
    setSaving(true);
    try { await onSave(draft); } finally { setSaving(false); }
  };

  return (
    <fieldset className="rounded-lg border border-divider px-3 pb-3">
      <legend className="px-1 text-sm font-medium">{t("comparison.preference.title")}</legend>
      <p className="mb-2 text-xs text-default-500">{t("comparison.preference.help")}</p>
      <div className="flex flex-wrap items-end gap-2">
        {dimensions.map(({ dimension, label }) => (
          <NumberInput
            key={dimension} className="w-40" size="sm" label={t(label)}
            min={0} max={100} step={1} value={draft.find(w => w.dimension === dimension)?.weight}
            onValueChange={v => setDraft(current => current.map(w => w.dimension === dimension ? { ...w, weight: v } : w))}
          />
        ))}
        {dirty && <Button size="sm" color="primary" variant="flat" isLoading={saving} isDisabled={!valid}
          onPress={() => void save()}>{t("common.action.save")}</Button>}
      </div>
      {!valid && <p className="mt-2 text-xs text-danger" role="alert">{t("comparison.preference.weightRange")}</p>}
    </fieldset>
  );
}
