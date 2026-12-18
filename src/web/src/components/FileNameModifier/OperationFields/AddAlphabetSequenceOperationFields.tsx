"use client";

import type { OperationFieldsProps } from "./types";

import React from "react";

import { NumberInput } from "../../bakaui";
import { getFieldRequirements } from "../validation";

import { FileNameModifierPosition } from "@/sdk/constants";
import { Input } from "@/components/bakaui-next/base";

const PositionType = FileNameModifierPosition;

const AddAlphabetSequenceOperationFields: React.FC<OperationFieldsProps> = ({
  operation,
  t,
  onChange,
}) => {
  const requirements = getFieldRequirements(operation);

  return (
    <>
      <Input
        className="w-full min-w-0"
        isRequired={requirements.alphabetStartChar}
        label={t<string>("FileNameModifier.Label.StartChar")}
        maxLength={1}
        placeholder={t<string>("FileNameModifier.Placeholder.StartChar")}
        value={operation.alphabetStartChar}
        onValueChange={(e) => onChange({ ...operation, alphabetStartChar: e })}
      />
      <NumberInput
        className="w-full min-w-0"
        isRequired={requirements.alphabetCount}
        label={t<string>("FileNameModifier.Label.Count")}
        placeholder={t<string>("FileNameModifier.Placeholder.Count")}
        size="sm"
        value={operation.alphabetCount}
        onValueChange={(e) => onChange({ ...operation, alphabetCount: e })}
      />
      {operation.position === PositionType.AtPosition && (
        <NumberInput
          className="w-full min-w-0"
          isRequired={requirements.positionIndex}
          label={t<string>("FileNameModifier.Label.PositionIndex")}
          placeholder={t<string>("FileNameModifier.Placeholder.PositionIndex")}
          size="sm"
          value={operation.positionIndex}
          onValueChange={(e) => onChange({ ...operation, positionIndex: e })}
        />
      )}
    </>
  );
};

export default AddAlphabetSequenceOperationFields;
