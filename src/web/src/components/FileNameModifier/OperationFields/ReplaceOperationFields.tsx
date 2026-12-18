"use client";

import type { Operation, OperationFieldsProps } from "./types";

import React from "react";

import { getFieldRequirements } from "../validation";

import { Checkbox, Input } from "@/components/bakaui-next/base";

const ReplaceOperationFields: React.FC<OperationFieldsProps> = ({ operation, t, onChange }) => {
  const handleChangeField = <K extends keyof Operation>(key: K, value: Operation[K]) =>
    onChange({ ...operation, [key]: value });

  const requirements = getFieldRequirements(operation);

  const isReplaceEntire = operation.replaceEntire || false;

  return (
    <>
      <Input
        className="w-full min-w-0"
        isDisabled={isReplaceEntire}
        isRequired={!isReplaceEntire && requirements.targetText}
        label={t<string>("FileNameModifier.Label.TargetText")}
        placeholder={t<string>("FileNameModifier.Placeholder.TargetText")}
        value={isReplaceEntire ? "" : operation.targetText || ""}
        onValueChange={(e) => handleChangeField("targetText", e)}
      />
      <Input
        className="w-full min-w-0"
        isRequired={requirements.text}
        label={t<string>("FileNameModifier.Label.Text")}
        placeholder={t<string>("FileNameModifier.Placeholder.Text")}
        value={operation.text || ""}
        onValueChange={(e) => handleChangeField("text", e)}
      />
      <div className="col-span-2 flex flex-wrap items-center gap-3">
        <Checkbox
          isDisabled={isReplaceEntire}
          isSelected={isReplaceEntire ? false : operation.regex || false}
          onValueChange={(value) => handleChangeField("regex", value)}
        >
          {t<string>("FileNameModifier.UseRegex")}
        </Checkbox>
        <Checkbox
          isSelected={isReplaceEntire}
          onValueChange={(value) => handleChangeField("replaceEntire", value)}
        >
          {t<string>("FileNameModifier.ReplaceEntire")}
        </Checkbox>
      </div>
    </>
  );
};

export default ReplaceOperationFields;
