import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { toast } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { PathMarkType, PathMatchMode, PathFilterFsType } from "@/sdk/constants";
import { markByExampleCandidates, preferredCandidate } from "../utils/markByExample";
import type { MarkByExampleCandidate } from "../utils/markByExample";
import type { BakabaseAbstractionsModelsDomainPathMark } from "@/sdk/Api";
import { markPathKey } from "../utils/markPathKey";

type Example = {
  path: string;
  candidates: MarkByExampleCandidate[];
  root: MarkByExampleCandidate;
};
const configFor = (layer: number) =>
  JSON.stringify({
    matchMode: PathMatchMode.Layer,
    layer,
    fsTypeFilter: PathFilterFsType.Directory,
  });

export function usePathMarkExample(onChanged: () => void) {
  const { t } = useTranslation();
  const [sample, setSample] = useState<Example>();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    sample: Example;
    attempt: number;
    paths: Set<string>;
    examples: string[];
    count: number;
  }>();
  const [failed, setFailed] = useState<Example>();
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
      .previewPathMarkMatchedPaths(
        {
          path: sample.root.rootPath,
          type: PathMarkType.Resource,
          configJson: configFor(sample.root.layer),
        },
        { signal: abort.signal, showErrorToast: false },
      )
      .then((response) => {
        if (abort.signal.aborted) return;
        if (response.code || !response.data) throw new Error(response.message);
        const paths = response.data.map((item) => item.path);
        setResult({
          sample,
          attempt,
          paths: new Set(paths.map(markPathKey)),
          examples: paths.slice(0, 5),
          count: paths.length,
        });
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(sample);
      });
    return () => abort.abort();
  }, [sample, attempt]);

  const start = (path: string, hasMarks: (path: string) => boolean) => {
    const candidates = markByExampleCandidates(path, hasMarks);
    const root = preferredCandidate(candidates);
    if (root) setSample({ path, candidates, root });
    else toast.warning(t("pathMarkConfig.markByExample.noAncestors"));
  };
  const preview =
    sample && result?.sample === sample && result.attempt === attempt ? result : undefined;
  const save = async () => {
    if (!sample || !preview || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    try {
      const response = await BApi.pathMark.addPathMark({
        path: sample.root.rootPath,
        type: PathMarkType.Resource,
        priority: 10,
        configJson: configFor(sample.root.layer),
      } as BakabaseAbstractionsModelsDomainPathMark);
      if (response.code) throw new Error(response.message);
      toast.success(t("pathMarkConfig.success.markAdded"));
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
    failed: !!sample && failed === sample,
    cancel: () => setSample(undefined),
    choose: (root: MarkByExampleCandidate) => setSample((value) => value && { ...value, root }),
    retry: () => {
      setFailed(undefined);
      setAttempt((value) => value + 1);
    },
  };
}
