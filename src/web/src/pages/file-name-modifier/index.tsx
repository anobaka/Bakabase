import "@/pages/toolPages.css";
import React from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineEdit } from "react-icons/ai";

import WorkflowIntegrationHint from "@/components/Workflow/WorkflowIntegrationHint";
import FileNameModifier from "@/components/FileNameModifier";
import ToolExecutionNotice from "@/components/ToolExecutionNotice";

const FileNameModifierPage: React.FC = () => {
  const { t } = useTranslation();

  return (
    <div className="bk-tool-page flex h-full min-h-0 min-w-0 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="bk-page-heading flex items-center gap-2">
            <AiOutlineEdit aria-hidden className="text-primary" />
            {t<string>("FileNameModifier.Title")}
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-default-500">
            {t<string>("fileNameModifier.page.description")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToolExecutionNotice tool="file-name-modifier" />
          <WorkflowIntegrationHint surface="fileAutomation" />
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <FileNameModifier initialFilePaths={[]} />
      </div>
    </div>
  );
};

export default FileNameModifierPage;
