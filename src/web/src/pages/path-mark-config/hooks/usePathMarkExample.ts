import type { MarkByExampleCandidate } from "../utils/markByExample";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type { BakabaseAbstractionsModelsViewPathMarkExampleMatch as Match } from "@/sdk/Api";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { markByExampleCandidates, preferredCandidate } from "../utils/markByExample";
import { markPathKey } from "../utils/markPathKey";

import { toast } from "@/components/bakaui";
import BApi from "@/sdk/BApi";

type Example = {
  path: string;
  candidates: MarkByExampleCandidate[];
  root: MarkByExampleCandidate;
  marks: readonly PathMark[];
};

type Preview = {
  sample: Example;
  attempt: number;
  paths: Map<string, Match>;
  layerRuleExists: boolean;
  revision: string;
  matches: string[];
};

export type ExampleMark = { source?: PathMark; existing: boolean };

export function usePathMarkExample(onChanged: () => void) {
  const { t } = useTranslation();
  const [sample, setSample] = useState<Example>();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Preview>();
  const [failed, setFailed] = useState<Example>();
  const [layerRule, setLayerRule] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);

  useEffect(() => {
    if (!sample) {
      setResult(undefined);
      setFailed(undefined);

      return;
    }
    const abort = new AbortController();

    BApi.pathMark
      .previewPathMarkExample(
        { rootPath: sample.root.rootPath, samplePath: sample.path },
        { signal: abort.signal, showErrorToast: false },
      )
      .then((response) => {
        if (abort.signal.aborted) return;
        if (response.code || !response.data) throw new Error(response.message);
        const matches = new Map<string, Match>();

        for (const match of response.data.matches) {
          const key = markPathKey(match.path);

          if (!matches.has(key)) matches.set(key, match);
        }

        setResult({
          sample,
          attempt,
          paths: matches,
          layerRuleExists: response.data.layerRuleExists,
          revision: response.data.revision,
          matches: [...matches.values()].map((m) => m.path),
        });
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(sample);
      });

    return () => abort.abort();
  }, [sample, attempt]);

  const start = (
    path: string,
    hasMarks: (path: string) => boolean,
    marks: readonly PathMark[] = [],
  ) => {
    if (saveLock.current) return;
    const candidates = markByExampleCandidates(path, hasMarks);
    const root = preferredCandidate(candidates);

    if (!root) {
      toast.warning(t("pathMarkConfig.markByExample.noAncestors"));

      return;
    }
    setSample({ path, candidates, root, marks });
    setSelected(marks.map((mark) => mark.id));
    setLayerRule(false);
  };
  const preview =
    sample && result?.sample === sample && result.attempt === attempt ? result : undefined;
  const copying = !layerRule && !!sample?.marks.length;
  const includesSample = !!sample && preview?.paths.has(markPathKey(sample.path));
  const plans = useMemo(() => {
    const targets = new Map<string, ExampleMark[]>();

    if (!sample || !preview || !includesSample) return targets;
    if (layerRule) {
      targets.set(markPathKey(sample.root.rootPath), [{ existing: preview.layerRuleExists }]);

      return targets;
    }
    const sources = sample.marks.filter((m) => selected.includes(m.id));

    for (const [key, match] of preview.paths) {
      if (copying && key === markPathKey(sample.path)) continue;
      targets.set(
        key,
        copying
          ? sources.map((source) => ({
              source,
              existing: match.existingSourceIds.includes(source.id),
            }))
          : [{ existing: match.directExists }],
      );
    }

    return targets;
  }, [sample, preview, includesSample, layerRule, copying, selected]);

  const count = [...plans.values()].filter((marks) => marks.some((mark) => !mark.existing)).length;
  const canSave = count > 0;
  const save = async () => {
    if (!sample || !preview || !canSave || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    try {
      const sources = copying
        ? sample.marks
            .filter((mark) => selected.includes(mark.id))
            .map(({ id, type, configJson, priority, expiresInSeconds }) => ({
              id,
              type,
              configJson,
              priority,
              expiresInSeconds,
            }))
        : [];
      const response = await BApi.pathMark.applyPathMarkExample(
        {
          matchedPaths: preview.matches,
          createLayerRule: layerRule,
          sources,
          revision: preview.revision,
        },
        { rootPath: sample.root.rootPath, samplePath: sample.path },
        { showErrorToast: false },
      );

      if (response.code || !response.data) throw new Error(response.message);
      const { previewChanged, createdCount, skippedCount } = response.data;

      if (previewChanged) {
        toast.warning(t("pathMarkConfig.markByExample.changed"));
      } else if (!createdCount) {
        toast.warning(t("pathMarkConfig.markByExample.duplicates"));
      } else {
        toast.success(
          t("pathMarkConfig.markByExample.saved", { count: createdCount, skipped: skippedCount }),
        );
      }
      setSample(undefined);
      onChanged();
    } catch {
      toast.danger(t("pathMarkConfig.error.saveMark"));
    } finally {
      setSaving(false);
      saveLock.current = false;
    }
  };

  return {
    sample,
    preview,
    start,
    save,
    saving,
    layerRule,
    setLayerRule,
    selected,
    setSelected,
    count,
    plans,
    copying,
    canSave,
    includesSample,
    failed: !!sample && failed === sample,
    cancel: () => {
      if (!saveLock.current) setSample(undefined);
    },
    choose: (root: MarkByExampleCandidate) => setSample((value) => value && { ...value, root }),
    retry: () => {
      setFailed(undefined);
      setAttempt((value) => value + 1);
    },
  };
}
