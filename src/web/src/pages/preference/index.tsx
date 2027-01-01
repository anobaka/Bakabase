import type { SearchFilterGroup } from "@/components/ResourceFilter/models";
import type { IProperty } from "@/components/Property/models";
import type {
  BakabaseModulesPreferenceModelsPreferenceAnchorEntry as AnchorEntry,
  BakabaseModulesPreferenceModelsViewPreferenceFeedbackViewModel as FeedbackRow,
  BakabaseModulesPreferenceModelsViewPreferenceProfileViewModel as PreferenceProfile,
} from "@/sdk/Api";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import {
  ClearOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { LuSparkles } from "react-icons/lu";

import ConfirmModal from "@/components/ConfirmModal";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import {
  Button as LegacyButton,
  Chip as LegacyChip,
  Input,
  Modal,
  NumberInput,
} from "@/components/bakaui";
import { Button, Chip, PageHeader, Switch } from "@/components/bakaui-next";
import { ResourceFilterController } from "@/components/ResourceFilter";
import { apiFilterGroupToInternal, internalFilterGroupToApi } from "@/pages/health-score/types";
import { usePageLoad } from "@/hooks/usePageLoad";
import BApi from "@/sdk/BApi";
import {
  BTaskStatus,
  PreferenceFeedbackVerdict,
  PropertyPool,
  ResourceProperty,
} from "@/sdk/constants";
import { useBTasksStore } from "@/stores/bTasks";

const PREFERENCE_TASK_ID = "PreferenceScoring";

const isEmptyFilter = (g: SearchFilterGroup | null | undefined): boolean => {
  if (!g) return true;
  return (g.filters ?? []).length === 0 && (g.groups ?? []).length === 0;
};

interface ProfileEditorModalProps {
  profile: PreferenceProfile;
  properties: IProperty[];
  onSaved: () => Promise<void>;
  onClose?: () => void;
  onDestroyed?: () => void;
}

function PreferenceProfileEditorModal({
  profile,
  properties,
  onSaved,
  onClose,
  onDestroyed,
}: ProfileEditorModalProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(profile.name ?? "");
  const [priority, setPriority] = useState(profile.priority ?? 0);
  const [innerSampling, setInnerSampling] = useState(!!profile.enableInnerPageSampling);
  const [filterGroup, setFilterGroup] = useState<SearchFilterGroup | undefined>(() =>
    apiFilterGroupToInternal(profile.membershipFilter),
  );
  const [ignored, setIgnored] = useState<Set<string>>(
    () => new Set(profile.ignoredProperties ?? []),
  );
  const [anchors, setAnchors] = useState<AnchorEntry[]>(() => profile.anchors ?? []);
  const [newAnchorText, setNewAnchorText] = useState("");
  const [saving, setSaving] = useState(false);

  const configurableProperties = properties.filter(
    (p) =>
      (p.pool === PropertyPool.Custom || p.pool === PropertyPool.Reserved) &&
      !(
        p.pool === PropertyPool.Reserved &&
        (p.id === ResourceProperty.Cover ||
          p.id === ResourceProperty.Introduction ||
          p.id === ResourceProperty.Name)
      ),
  );

  const toggleIgnoredProp = (key: string) => {
    setIgnored((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const addManualAnchor = () => {
    const clean = newAnchorText.trim();
    if (!clean) return;
    const key = `anc:creator:${clean.toLowerCase()}`;
    if (!anchors.some((a) => a.key?.toLowerCase() === key)) {
      setAnchors([
        {
          key,
          displayLabel: clean,
          kind: "creator",
          alwaysRecommend: true,
          positiveCount: 1,
          negativeCount: 0,
          isManual: true,
        },
        ...anchors,
      ]);
    }
    setNewAnchorText("");
  };

  const save = async () => {
    setSaving(true);
    try {
      await BApi.preference.patchPreferenceProfile(profile.id!, {
        name: name.trim() || t<string>("preference.profile.defaultName"),
        priority,
        enableInnerPageSampling: innerSampling,
        updateMembershipFilter: true,
        membershipFilter: isEmptyFilter(filterGroup)
          ? undefined
          : internalFilterGroupToApi(filterGroup),
        ignoredProperties: [...ignored],
        anchors,
      });
      toast.success(t<string>("preference.toast.saved"));
      await onSaved();
      onClose?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      defaultVisible
      footer={false}
      size="4xl"
      title={`${t<string>("preference.action.edit")} · ${profile.name}`}
      onClose={onClose}
      onDestroyed={onDestroyed}
    >
      <div className="flex max-h-[75vh] flex-col gap-5 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label={t<string>("healthScore.label.name")}
            size="sm"
            value={name}
            onValueChange={setName}
          />
          <NumberInput
            label={t<string>("healthScore.label.priority")}
            size="sm"
            value={priority}
            onValueChange={(v) => setPriority(Number.isFinite(v) ? v : 0)}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-default-200 p-3">
          <span className="text-sm">{t<string>("preference.profile.innerSampling")}</span>
          <Switch isSelected={innerSampling} size="sm" onValueChange={setInnerSampling} />
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-default-200 p-3">
          <span className="text-sm font-medium">{t<string>("preference.profile.membership")}</span>
          <ResourceFilterController group={filterGroup} onGroupChange={setFilterGroup} />
        </div>

        {configurableProperties.length > 0 && (
          <div className="flex flex-col gap-2 rounded-lg border border-default-200 p-3">
            <div>
              <span className="text-sm font-medium">
                {t<string>("preference.profile.ignoredProperties")}
              </span>
              <p className="text-xs text-default-500">
                {t<string>("preference.profile.ignoredPropertiesHint")}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {configurableProperties.map((p) => {
                const key = `${p.pool}:${p.id}`;
                const isIgnored = ignored.has(key);
                return (
                  <LegacyButton
                    key={key}
                    color={isIgnored ? "default" : "primary"}
                    size="sm"
                    variant={isIgnored ? "bordered" : "flat"}
                    onPress={() => toggleIgnoredProp(key)}
                  >
                    {p.name} ·{" "}
                    {t<string>(
                      isIgnored
                        ? "preference.profile.propIgnored"
                        : "preference.profile.propUsed",
                    )}
                  </LegacyButton>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 rounded-lg border border-default-200 p-3">
          <div>
            <span className="text-sm font-medium">{t<string>("preference.anchors.title")}</span>
            <p className="text-xs text-default-500">
              {t<string>("preference.anchors.description")}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Input
              placeholder={t<string>("preference.anchors.inputPlaceholder")}
              size="sm"
              value={newAnchorText}
              onKeyDown={(e) => {
                if (e.key === "Enter") addManualAnchor();
              }}
              onValueChange={setNewAnchorText}
            />
            <LegacyButton color="primary" size="sm" variant="flat" onPress={addManualAnchor}>
              {t<string>("preference.action.addCreatorAnchor")}
            </LegacyButton>
          </div>

          {anchors.length === 0 ? (
            <p className="py-2 text-xs text-default-400">{t<string>("preference.anchors.empty")}</p>
          ) : (
            <div className="flex max-h-48 flex-col divide-y divide-default-100 overflow-y-auto">
              {anchors.map((anc, idx) => (
                <div key={anc.key ?? idx} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <span className="text-sm font-medium">{anc.displayLabel || anc.key}</span>
                    <span className="ml-2 text-xs text-default-400">
                      +{anc.positiveCount ?? 0} / -{anc.negativeCount ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <LegacyButton
                      color={anc.alwaysRecommend ? "secondary" : "default"}
                      size="sm"
                      variant={anc.alwaysRecommend ? "solid" : "flat"}
                      onPress={() => {
                        const next = [...anchors];
                        next[idx] = { ...anc, alwaysRecommend: !anc.alwaysRecommend };
                        setAnchors(next);
                      }}
                    >
                      {t<string>(
                        anc.alwaysRecommend
                          ? "preference.anchors.alwaysRecommend"
                          : "preference.anchors.normalWeight",
                      )}
                    </LegacyButton>
                    <LegacyButton
                      color="danger"
                      isIconOnly
                      size="sm"
                      variant="light"
                      onPress={() => setAnchors(anchors.filter((_, i) => i !== idx))}
                    >
                      <DeleteOutlined />
                    </LegacyButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <LegacyButton size="sm" variant="light" onPress={onClose}>
            {t<string>("preference.action.cancel")}
          </LegacyButton>
          <LegacyButton color="primary" isLoading={saving} size="sm" onPress={save}>
            {t<string>("preference.action.save")}
          </LegacyButton>
        </div>
      </div>
    </Modal>
  );
}

const PreferencePage = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [profiles, setProfiles] = useState<PreferenceProfile[]>([]);
  const [feedbacks, setFeedbacks] = useState<FeedbackRow[]>([]);
  const [properties, setProperties] = useState<IProperty[]>([]);

  const scoringTask = useBTasksStore((s) => s.tasks.find((task) => task.id === PREFERENCE_TASK_ID));
  const isRunning = scoringTask?.status === BTaskStatus.Running;

  const load = async () => {
    const [profRes, fbRes, propRes] = await Promise.all([
      BApi.preference.getAllPreferenceProfiles(),
      BApi.preference.getRecentPreferenceFeedbacks({ limit: 30, includeRevoked: false }),
      BApi.property.getPropertiesByPool(PropertyPool.All),
    ]);
    if (profRes.code) return false;
    setProfiles(profRes.data ?? []);
    setFeedbacks(fbRes.data ?? []);
    setProperties((propRes.data ?? []) as IProperty[]);
  };

  const initialLoad = usePageLoad(load);
  if (initialLoad) return initialLoad;

  const openEditor = (p: PreferenceProfile) => {
    createPortal(PreferenceProfileEditorModal, {
      profile: p,
      properties,
      onSaved: async () => {
        await load();
      },
    });
  };

  const handleAdd = async () => {
    const r = await BApi.preference.addPreferenceProfile();
    await load();
    if (r.data) openEditor(r.data);
  };

  const handleRunNow = async () => {
    await BApi.preference.runPreferenceScoringNow();
    await load();
  };

  const handleClearCaches = () => {
    createPortal(ConfirmModal, {
      title: t<string>("preference.action.clearCaches"),
      message: t<string>("preference.confirm.clearCaches"),
      confirmLabel: t<string>("preference.action.clearCaches"),
      destructive: true,
      onConfirm: async () => {
        await BApi.preference.clearAllPreferenceCaches();
        toast.success(t<string>("preference.toast.cacheCleared"));
        await load();
      },
    });
  };

  const handleDelete = (id: number) => {
    createPortal(ConfirmModal, {
      title: t<string>("preference.action.delete"),
      message: t<string>("preference.confirm.delete"),
      confirmLabel: t<string>("common.action.delete"),
      destructive: true,
      onConfirm: async () => {
        await BApi.preference.deletePreferenceProfile(id);
        await load();
      },
    });
  };

  return (
    <div className="bk-page flex w-full min-w-0 flex-col gap-4">
      <PageHeader
        actions={
          <>
            <LegacyButton
              color="primary"
              isLoading={isRunning}
              startContent={<ThunderboltOutlined />}
              variant="flat"
              onPress={handleRunNow}
            >
              {isRunning
                ? `${t<string>("preference.action.running")} ${scoringTask?.percentage ?? 0}%`
                : t<string>("preference.action.runNow")}
            </LegacyButton>
            <LegacyButton
              color="warning"
              startContent={<ClearOutlined className="text-lg" />}
              variant="flat"
              onPress={handleClearCaches}
            >
              {t<string>("preference.action.clearCaches")}
            </LegacyButton>
            <Button
              intent="primary"
              startContent={<PlusOutlined className="text-lg" />}
              onPress={handleAdd}
            >
              {t<string>("preference.action.add")}
            </Button>
          </>
        }
        description={t<string>("preference.description")}
        icon={<LuSparkles />}
        title={t<string>("preference.title")}
      />

      {profiles.length === 0 ? (
        <div className="bk-page-surface flex flex-col items-center gap-3 p-10 text-center">
          <LuSparkles className="text-3xl text-primary" />
          <p className="text-sm text-default-500">{t<string>("preference.description")}</p>
          <Button intent="primary" startContent={<PlusOutlined />} onPress={handleAdd}>
            {t<string>("preference.action.add")}
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-[repeat(auto-fill,minmax(min(100%,34rem),1fr))]">
          {profiles.map((p) => {
            const group = apiFilterGroupToInternal(p.membershipFilter);
            const thresholds = p.thresholds;
            return (
              <div
                key={p.id}
                className="bk-page-surface flex flex-col justify-between gap-3 p-4"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Switch
                        isSelected={!!p.enabled}
                        size="sm"
                        onValueChange={async (enabled) => {
                          await BApi.preference.patchPreferenceProfile(p.id!, { enabled });
                          await load();
                        }}
                      />
                      <span className="text-base font-semibold">{p.name}</span>
                      <Chip size="sm" tone="neutral">
                        {t<string>("healthScore.label.priority")}: {p.priority ?? 0}
                      </Chip>
                      {p.lastMatchedResourceCount != null && (
                        <LegacyChip color="primary" size="sm" variant="flat">
                          {t<string>("preference.profile.matchedCount", {
                            count: p.lastMatchedResourceCount,
                          })}
                        </LegacyChip>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <LegacyButton
                        isIconOnly
                        size="sm"
                        title={t<string>("preference.action.edit")}
                        variant="light"
                        onPress={() => openEditor(p)}
                      >
                        <EditOutlined />
                      </LegacyButton>
                      <LegacyButton
                        isIconOnly
                        size="sm"
                        title={t<string>("preference.action.duplicate")}
                        variant="light"
                        onPress={async () => {
                          await BApi.preference.duplicatePreferenceProfile(p.id!);
                          await load();
                        }}
                      >
                        <CopyOutlined />
                      </LegacyButton>
                      <LegacyButton
                        color="danger"
                        isIconOnly
                        size="sm"
                        title={t<string>("preference.action.delete")}
                        variant="light"
                        onPress={() => handleDelete(p.id!)}
                      >
                        <DeleteOutlined />
                      </LegacyButton>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs text-default-500">
                    <span>
                      {t<string>("preference.profile.samples", {
                        pos: p.positiveSampleCount ?? 0,
                        neg: p.negativeSampleCount ?? 0,
                      })}
                    </span>
                    {thresholds && (
                      <span>
                        ·{" "}
                        {t<string>("preference.profile.thresholds", {
                          top: Math.round(thresholds.stronglyRecommended ?? 68),
                          rec: Math.round(thresholds.recommended ?? 50),
                          maybe: Math.round(thresholds.maybe ?? 32),
                        })}
                      </span>
                    )}
                  </div>

                  {isEmptyFilter(group) ? (
                    <div className="text-xs text-default-400">
                      {t<string>("preference.profile.scopeAll")}
                    </div>
                  ) : (
                    <ResourceFilterController isReadonly group={group} />
                  )}

                  {!!p.anchors?.length && (
                    <div className="flex flex-wrap items-center gap-1 pt-1">
                      <span className="text-xs text-default-500">
                        {t<string>("preference.anchors.title")}:
                      </span>
                      {p.anchors.slice(0, 8).map((a, idx) => (
                        <LegacyChip
                          key={a.key ?? idx}
                          color={a.alwaysRecommend ? "secondary" : "default"}
                          size="sm"
                          variant="flat"
                        >
                          {a.displayLabel || a.key}
                        </LegacyChip>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Feedback Timeline with 1-Click Undo */}
      <section className="bk-page-surface flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold">{t<string>("preference.feedbacks.title")}</h2>
        {feedbacks.length === 0 ? (
          <p className="text-xs text-default-400">{t<string>("preference.feedbacks.empty")}</p>
        ) : (
          <div className="flex flex-col divide-y divide-default-100">
            {feedbacks.map((fb) => {
              const isLike = fb.verdict === PreferenceFeedbackVerdict.Like;
              return (
                <div
                  key={fb.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <LegacyChip color={isLike ? "success" : "danger"} size="sm" variant="flat">
                      {t<string>(
                        isLike ? "preference.feedbacks.liked" : "preference.feedbacks.disliked",
                      )}
                    </LegacyChip>
                    <span className="truncate font-medium">
                      {fb.targetTitle || fb.externalTargetKey || `#${fb.resourceId}`}
                    </span>
                    {fb.ignoreCoverStyle && (
                      <LegacyChip color="secondary" size="sm" variant="bordered">
                        {t<string>("preference.diagnosis.ignoreCoverStyle")}
                      </LegacyChip>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {fb.createdAt && (
                      <span className="text-xs text-default-400">
                        {new Date(fb.createdAt).toLocaleString()}
                      </span>
                    )}
                    <LegacyButton
                      size="sm"
                      variant="flat"
                      onPress={async () => {
                        if (fb.id == null) return;
                        await BApi.preference.revokePreferenceFeedbackById(fb.id);
                        toast.success(t<string>("preference.toast.feedbackUndone"));
                        await load();
                      }}
                    >
                      {t<string>("preference.action.undo")}
                    </LegacyButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default PreferencePage;
