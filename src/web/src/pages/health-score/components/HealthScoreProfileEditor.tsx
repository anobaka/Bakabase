import type { SearchFilterGroup } from "@/components/ResourceFilter/models";
import type { HealthScoreProfile } from "@/pages/health-score/types";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";

import { scoreNumberSlots } from "./scoreNumberSlots";
import { RulesEditor } from "./RulesEditor";

import { Modal, NumberInput, Tooltip } from "@/components/bakaui";
import { Input, Tabs } from "@/components/bakaui-next";
import { ResourceFilterController } from "@/components/ResourceFilter";
import BApi from "@/sdk/BApi";
import { apiFilterGroupToInternal, internalFilterGroupToApi } from "@/pages/health-score/types";

interface Props {
  profile: HealthScoreProfile;
  onClose: () => void;
  onSaved: () => void;
}

const isEmptyInternalFilter = (g: SearchFilterGroup | null | undefined): boolean => {
  if (!g) return true;
  const filters = (g.filters ?? []).length;
  const groups = (g.groups ?? []).length;

  return filters === 0 && groups === 0;
};

export const HealthScoreProfileEditor = ({ profile, onClose, onSaved }: Props) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<HealthScoreProfile>({ ...profile });
  // Filter is edited in the ResourceFilterController's internal shape (`dbValue`),
  // then converted back to the API's DB shape (`value`) when persisting.
  const [filterGroup, setFilterGroup] = useState<SearchFilterGroup | undefined>(() =>
    apiFilterGroupToInternal(profile.membershipFilter),
  );
  const [activeTab, setActiveTab] = useState("basic");
  const [saving, setSaving] = useState(false);
  const isEmpty = useMemo(() => isEmptyInternalFilter(filterGroup), [filterGroup]);

  const save = async () => {
    setSaving(true);
    try {
      await BApi.healthScore.patchHealthScoreProfile(draft.id, {
        name: draft.name,
        enabled: draft.enabled,
        priority: draft.priority,
        baseScore: draft.baseScore,
        membershipFilter: internalFilterGroupToApi(filterGroup) as any,
        rules: draft.rules as any,
      });
      toast.success(t<string>("healthScore.toast.saved"));
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      defaultVisible
      useNextActions
      footer={{
        actions: ["cancel", "ok"],
        okProps: { children: t<string>("healthScore.action.save"), isLoading: saving },
      }}
      size="4xl"
      title={draft.name}
      onClose={onClose}
      onOk={save}
    >
      <Tabs
        items={[
          {
            key: "basic",
            label: t<string>("healthScore.tab.basic"),
            content: (
              <div className="mt-1 flex min-w-0 flex-col gap-4">
                <Input
                  label={t<string>("healthScore.label.name")}
                  value={draft.name ?? ""}
                  onValueChange={(v) => setDraft({ ...draft, name: v })}
                />
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <Tooltip content={t<string>("healthScore.tip.priority")}>
                    <NumberInput
                      className="min-w-0"
                      classNames={scoreNumberSlots}
                      label={t<string>("healthScore.label.priority")}
                      value={draft.priority ?? 0}
                      onValueChange={(v) => setDraft({ ...draft, priority: Number(v ?? 0) })}
                    />
                  </Tooltip>
                  <NumberInput
                    className="min-w-0"
                    classNames={scoreNumberSlots}
                    label={t<string>("healthScore.label.baseScore")}
                    value={draft.baseScore ?? 100}
                    onValueChange={(v) => setDraft({ ...draft, baseScore: Number(v ?? 100) })}
                  />
                </div>
              </div>
            ),
          },
          {
            key: "resources",
            label: t<string>("healthScore.tab.resources"),
            content: (
              <div className="mt-2 flex flex-col gap-2">
                {isEmpty && (
                  <div className="text-default-500 text-sm">
                    {t<string>("healthScore.empty.allResources")}
                  </div>
                )}
                <ResourceFilterController
                  filterLayout="vertical"
                  group={filterGroup}
                  onGroupChange={setFilterGroup}
                />
              </div>
            ),
          },
          {
            key: "rules",
            label: t<string>("healthScore.tab.rules"),
            content: (
              <div className="mt-2">
                <RulesEditor
                  rules={draft.rules ?? []}
                  onChange={(rules) => setDraft({ ...draft, rules })}
                />
              </div>
            ),
          },
        ]}
        label={draft.name || t<string>("menu.healthScore")}
        value={activeTab}
        onValueChange={setActiveTab}
      />
    </Modal>
  );
};
