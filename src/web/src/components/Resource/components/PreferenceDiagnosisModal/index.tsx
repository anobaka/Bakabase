import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";

import { Button, Chip, Modal, Spinner } from "@/components/bakaui";
import PreferenceBadge from "@/components/PreferenceBadge";
import { useResourceApi } from "@/features/management/resourceContext";
import { PreferenceFeedbackVerdict, type PreferenceTier } from "@/sdk/constants";

interface ReasonItem {
  code?: string;
  label?: string;
  delta?: number;
  kind?: string;
}

interface DiagnosisRow {
  profileId: number;
  profileName: string;
  profileEnabled: boolean;
  priority: number;
  score: number;
  tier: PreferenceTier;
  innerDivergence: boolean;
  feedbackVerdict?: PreferenceFeedbackVerdict | null;
  ignoreCoverStyle: boolean;
  reasons?: ReasonItem[];
  evaluatedAt: string;
}

interface Props {
  resourceId: number;
  resourceTitle?: string;
  onFeedbackChanged?: () => void;
  onClose?: () => void;
  onDestroyed?: () => void;
}

export const PreferenceDiagnosisModal = ({
  resourceId,
  resourceTitle,
  onFeedbackChanged,
  onClose,
  onDestroyed,
}: Props) => {
  const api = useResourceApi();
  const { t } = useTranslation();
  const [rows, setRows] = useState<DiagnosisRow[]>();
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    const res = await api.preference.getPreferenceDiagnosisForResource(resourceId);
    setRows((res.data ?? []) as DiagnosisRow[]);
  }, [api, resourceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const primary = rows?.[0];
  const ignoreCoverActive = !!primary?.ignoreCoverStyle;
  const isDismissed = primary?.feedbackVerdict === PreferenceFeedbackVerdict.Dislike;

  const toggleIgnoreCoverStyle = async () => {
    setSubmitting(true);
    try {
      await api.preference.recordPreferenceFeedback({
        resourceId,
        targetTitle: resourceTitle,
        verdict: PreferenceFeedbackVerdict.Like,
        ignoreCoverStyle: !ignoreCoverActive,
      });
      await load();
      onFeedbackChanged?.();
    } finally {
      setSubmitting(false);
    }
  };

  const toggleDismiss = async () => {
    setSubmitting(true);
    try {
      if (isDismissed) {
        await api.preference.revokePreferenceFeedbackByTarget({ resourceId });
        toast.success(t<string>("preference.toast.feedbackUndone"));
      } else {
        await api.preference.recordPreferenceFeedback({
          resourceId,
          targetTitle: resourceTitle,
          verdict: PreferenceFeedbackVerdict.Dislike,
          ignoreCoverStyle: false,
        });
        toast.success(t<string>("preference.toast.markedNotInterested"));
      }
      await load();
      onFeedbackChanged?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      defaultVisible
      footer={false}
      size="2xl"
      title={t<string>("preference.diagnosis.title")}
      onClose={onClose}
      onDestroyed={onDestroyed}
    >
      {!rows ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-default-500">
          <p>{t<string>("preference.diagnosis.empty")}</p>
          <div className="flex items-center gap-2">
            <Button isDisabled={submitting} size="sm" variant="flat" onPress={toggleDismiss}>
              {isDismissed
                ? t<string>("preference.action.undo")
                : t<string>("preference.action.notInterested")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              color={ignoreCoverActive ? "secondary" : "default"}
              isDisabled={submitting}
              size="sm"
              variant={ignoreCoverActive ? "solid" : "flat"}
              onPress={toggleIgnoreCoverStyle}
            >
              {t<string>(
                ignoreCoverActive
                  ? "preference.diagnosis.ignoreCoverStyleActive"
                  : "preference.diagnosis.ignoreCoverStyle",
              )}
            </Button>
            <Button
              color={isDismissed ? "default" : "danger"}
              isDisabled={submitting}
              size="sm"
              variant="flat"
              onPress={toggleDismiss}
            >
              {isDismissed
                ? t<string>("preference.action.undo")
                : t<string>("preference.action.notInterested")}
            </Button>
          </div>

          {rows.map((row) => {
            const reasons = row.reasons ?? [];
            return (
              <div
                key={row.profileId}
                className="flex flex-col gap-2 rounded-lg border border-default-200 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{row.profileName}</span>
                    <span className="text-xs text-default-400">
                      {t<string>("preference.diagnosis.referenceScore", {
                        score: Math.round(row.score),
                      })}
                    </span>
                  </div>
                  <PreferenceBadge
                    dismissed={row.feedbackVerdict === PreferenceFeedbackVerdict.Dislike}
                    mode="tier"
                    score={row.score}
                    showLow
                    tier={row.tier}
                  />
                </div>

                {row.innerDivergence && (
                  <Chip color="warning" size="sm" variant="flat">
                    {t<string>("preference.badge.innerDivergence")}
                  </Chip>
                )}

                {reasons.length === 0 ? (
                  <div className="text-xs italic text-default-400">
                    {t<string>("preference.diagnosis.noReasons")}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {reasons.map((r, idx) => {
                      const delta = r.delta ?? 0;
                      return (
                        <div
                          key={r.code ?? idx}
                          className="flex items-center justify-between gap-2 rounded-md bg-default-50 px-2.5 py-1.5 text-sm"
                        >
                          <span>{r.label}</span>
                          <Chip
                            color={delta < 0 ? "danger" : "success"}
                            size="sm"
                            variant="flat"
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </Chip>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
};

export default PreferenceDiagnosisModal;
