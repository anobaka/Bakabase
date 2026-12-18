import type { DestroyableProps } from "@/components/bakaui/types";
import type { components } from "@/sdk/BApi2";

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { workflowLabel } from "./builtinLabels";
import { PresetUsage, workflowPresetGuide } from "./presetGuides";
import { EDITOR_TEMPLATES } from "./CanvasEditor/templates";
import TriggerUsageSummary from "./TriggerUsageSummary";
import { useWorkflowTriggerDescriptors } from "./triggerPresentation";

import { Modal } from "@/components/bakaui";
import { Button } from "@/components/bakaui-next/base";

type Workflow =
  components["schemas"]["Bakabase.Modules.Workflow.Abstractions.Models.View.WorkflowDefinitionViewModel"];

interface Props extends DestroyableProps {
  workflows: Workflow[];
  onChoose: (path: string) => void;
  triggerKind?: string;
}

const TemplateLibrary = ({ workflows, onChoose, onDestroyed, triggerKind }: Props) => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);
  const { data: triggers } = useWorkflowTriggerDescriptors();
  const entries = [
    ...["fileCleaning", "externalDownload", "manualPostDownload", "localProcessing"].map((id) => ({
      id,
      title: t(`workflow.template.${id}.name`),
      guide: id,
      triggerKind: EDITOR_TEMPLATES[id].triggerKind,
      path: `/workflows/editor?template=${id}`,
    })),
    ...workflows
      .filter(
        (wf) =>
          wf.isBuiltin &&
          !["externalDownload", "localProcessing"].includes(workflowPresetGuide(wf) ?? ""),
      )
      .map((wf) => ({
        id: String(wf.id),
        title: workflowLabel(wf, t),
        guide: workflowPresetGuide(wf),
        triggerKind: wf.triggerKind,
        path: `/workflows/editor?id=${wf.id}`,
      })),
  ].filter((entry) => !triggerKind || entry.triggerKind === triggerKind);

  return (
    <Modal
      useNextActions
      className="bk-tool-dialog bk-workflow-templates"
      footer={{ actions: ["cancel"] }}
      size="4xl"
      title={t("workflow.templates.title")}
      visible={visible}
      onClose={() => setVisible(false)}
      onDestroyed={onDestroyed}
    >
      <p className="text-sm leading-relaxed text-default-500">
        {t("workflow.templates.description")}
      </p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {entries.map((entry) => (
          <section key={entry.id} className="bk-template-card flex min-w-0 flex-col gap-3 p-4">
            <h3 className="text-sm font-semibold">{entry.title}</h3>
            <TriggerUsageSummary
              compact
              trigger={triggers?.find((item) => item.kind === entry.triggerKind)}
              triggerKind={entry.triggerKind}
            />
            {entry.guide && <PresetUsage guide={entry.guide} />}
            <Button
              className="bk-template-action self-start"
              size="sm"
              onPress={() => {
                setVisible(false);
                onChoose(entry.path);
              }}
            >
              {t("workflow.templates.configure")}
            </Button>
          </section>
        ))}
      </div>
    </Modal>
  );
};

export default TemplateLibrary;
