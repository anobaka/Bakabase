import type { BakabaseModulesComparisonModelsViewComparisonResultPairViewModel as Pair } from "@/sdk/Api";
import ComparisonPairEvidence from "./ComparisonPairEvidence";
import type { Plan } from "./reviewSelection";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Spinner } from "@/components/bakaui";
import BApi from "@/sdk/BApi";

interface Props {
  plan: Plan;
  groupId: number;
  keeper: number;
  resourceId: number;
  revision: number;
  names: Map<number, string>;
  onClose: () => void;
}

export default function ComparisonMatchDetails({
  plan,
  groupId,
  keeper,
  resourceId,
  revision,
  names,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const [pair, setPair] = useState<Pair | null>();
  useEffect(() => {
    const request = new AbortController();
    setPair(undefined);
    BApi.comparison
      .getComparisonDirectPair(
        plan.id,
        groupId,
        { keeperResourceId: keeper, resourceId },
        { signal: request.signal, showErrorToast: false },
      )
      .then((result) => {
        if (!request.signal.aborted) setPair(result.code ? null : (result.data ?? null));
      })
      .catch(() => {
        if (!request.signal.aborted) setPair(null);
      });
    return () => request.abort();
  }, [plan.id, groupId, keeper, resourceId, revision]);

  const displayName = (id: number) => names.get(id) || "#" + id;
  return (
    <Modal
      visible
      size="lg"
      title={t("comparison.review.evidence")}
      footer={false}
      onClose={onClose}
    >
      {pair === undefined ? (
        <Spinner />
      ) : !pair ? (
        <p role="status">{t("comparison.review.evidenceUnavailable")}</p>
      ) : (
        <ComparisonPairEvidence pair={pair} rules={plan.rules} getName={displayName} />
      )}
    </Modal>
  );
}
