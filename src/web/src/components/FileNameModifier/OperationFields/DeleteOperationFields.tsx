"use client";

import type { Operation, OperationFieldsProps } from "./types";

import React from "react";

import { NumberInput, Select } from "../../bakaui";
import { getFieldRequirements } from "../validation";

import { FileNameModifierPosition, fileNameModifierPositions } from "@/sdk/constants";
import { Input } from "@/components/bakaui-next/base";

const PositionType = FileNameModifierPosition;
const PositionTypeOptions = fileNameModifierPositions.map((opt) => ({
  label: "FileNameModifier.PositionType." + FileNameModifierPosition[opt.value],
  value: opt.value,
}));

const DeleteOperationFields: React.FC<OperationFieldsProps> = ({ operation, t, onChange }) => {
  const handleChangeField = <K extends keyof Operation>(key: K, value: Operation[K]) =>
    onChange({ ...operation, [key]: value });

  const requirements = getFieldRequirements(operation);

  return (
    <>
      <NumberInput
        className="w-full min-w-0"
        isRequired={requirements.deleteCount}
        label={t<string>("FileNameModifier.Label.DeleteCount")}
        minValue={1}
        placeholder={t<string>("FileNameModifier.Placeholder.DeleteCount")}
        size="sm"
        value={operation.deleteCount}
        onValueChange={(e) => handleChangeField("deleteCount", e)}
      />
      <NumberInput
        className="w-full min-w-0"
        isRequired={requirements.deleteStartPosition}
        label={t<string>("FileNameModifier.Label.DeleteStartPosition")}
        minValue={0}
        placeholder={t<string>("FileNameModifier.Placeholder.DeleteStartPosition")}
        size="sm"
        value={operation.deleteStartPosition}
        onValueChange={(e) => handleChangeField("deleteStartPosition", e)}
      />
      <Input
        className="w-full min-w-0"
        isRequired={requirements.targetText}
        label={t<string>("FileNameModifier.Label.MatchText")}
        placeholder={t<string>("FileNameModifier.Placeholder.MatchText")}
        value={operation.targetText || ""}
        onValueChange={(e) => handleChangeField("targetText", e)}
      />
      <Select
        disallowEmptySelection
        className="w-full min-w-0"
        classNames={{ trigger: "bk-tool-trigger", label: "bk-tool-picker-label" }}
        dataSource={PositionTypeOptions.map((opt) => ({
          label: t<string>(opt.label),
          value: opt.value,
        }))}
        isRequired={requirements.position}
        label={t<string>("FileNameModifier.Label.PositionType")}
        labelPlacement="outside-top"
        placeholder={t<string>("FileNameModifier.Placeholder.PositionType")}
        selectedKeys={[operation.position?.toString() || ""]}
        size="sm"
        onSelectionChange={(keys) => {
          const key = parseInt(Array.from(keys)[0] as string);

          if (key !== operation.position) {
            handleChangeField("position", key as Operation["position"]);
          }
        }}
      />
      {operation.position === PositionType.AtPosition && (
        <NumberInput
          className="w-full min-w-0"
          isRequired={requirements.positionIndex}
          label={t<string>("FileNameModifier.Label.PositionIndex")}
          placeholder={t<string>("FileNameModifier.Placeholder.PositionIndex")}
          size="sm"
          value={operation.positionIndex}
          onValueChange={(e) => handleChangeField("positionIndex", e)}
        />
      )}
    </>
  );
};

export default DeleteOperationFields;
