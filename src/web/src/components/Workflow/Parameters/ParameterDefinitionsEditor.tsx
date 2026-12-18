import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineDelete, AiOutlinePlus } from "react-icons/ai";

import ParameterValueField from "./ParameterValueField";
import { emptyParameterValue, parameterTypes, type WorkflowParameter } from "./model";

import { Accordion, AccordionItem, Select } from "@/components/bakaui";
import { Button, Input, Switch } from "@/components/bakaui-next/base";

export default function ParameterDefinitionsEditor({
  parameters,
  onChange,
  onValidityChange,
}: {
  parameters: WorkflowParameter[];
  onChange: (parameters: WorkflowParameter[]) => void;
  onValidityChange: (valid: boolean) => void;
}) {
  const { t } = useTranslation();
  const [invalid, setInvalid] = useState<Set<number>>(new Set());
  const update = (index: number, changes: Partial<WorkflowParameter>) =>
    onChange(
      parameters.map((parameter, i) => (i === index ? { ...parameter, ...changes } : parameter)),
    );
  const report = (index: number, valid: boolean) => {
    setInvalid((previous) => {
      if (previous.has(index) === !valid) return previous;
      const next = new Set(previous);

      if (valid) next.delete(index);
      else next.add(index);
      onValidityChange(next.size === 0);

      return next;
    });
  };

  return (
    <Accordion className="mb-2 px-1" variant="light">
      <AccordionItem
        key="parameters"
        title={t("workflow.parameters.title", { count: parameters.length })}
      >
        <div className="space-y-3 pb-2">
          <p className="text-xs text-default-500">{t("workflow.parameters.contractHint")}</p>
          {parameters.map((parameter, index) => (
            <div key={index} className="bk-page-surface min-w-0 space-y-2 p-3">
              <div className="grid items-end gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_auto]">
                <Input
                  isInvalid={
                    !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(parameter.key) ||
                    parameters.filter((item) => item.key === parameter.key).length > 1
                  }
                  label={t("workflow.parameters.key")}
                  value={parameter.key}
                  onValueChange={(key) => update(index, { key })}
                />
                <Input
                  label={t("workflow.parameters.label")}
                  value={parameter.label ?? ""}
                  onValueChange={(label) => update(index, { label })}
                />
                <Select
                  disallowEmptySelection
                  dataSource={parameterTypes.map((type) => ({
                    value: type,
                    label: t(`workflow.parameters.type.${type}`),
                  }))}
                  label={t("workflow.parameters.type")}
                  selectedKeys={[parameter.type]}
                  size="sm"
                  onSelectionChange={(keys) => {
                    const type = String(Array.from(keys)[0]);

                    update(index, {
                      type,
                      format: undefined,
                      allowedValues: undefined,
                      defaultValue:
                        parameter.defaultValue == null ? undefined : emptyParameterValue(type),
                    });
                    report(index, true);
                  }}
                />
                <Button
                  iconOnly
                  aria-label={t("workflow.parameters.remove", { key: parameter.key })}
                  data-tool-danger=""
                  intent="ghost"
                  size="sm"
                  onPress={() => {
                    onChange(parameters.filter((_, i) => i !== index));
                    setInvalid(new Set());
                    onValidityChange(true);
                  }}
                >
                  <AiOutlineDelete />
                </Button>
              </div>
              <Input
                label={t("workflow.parameters.description")}
                value={parameter.description ?? ""}
                onValueChange={(description) => update(index, { description })}
              />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Switch
                  isSelected={parameter.required}
                  onValueChange={(required) => update(index, { required })}
                >
                  {t("workflow.parameters.required")}
                </Switch>
                <Switch
                  isSelected={parameter.sensitive}
                  onValueChange={(sensitive) =>
                    update(index, {
                      sensitive,
                      displayInRun: sensitive ? false : parameter.displayInRun,
                    })
                  }
                >
                  {t("workflow.parameters.sensitive")}
                </Switch>
                <Switch
                  isDisabled={parameter.sensitive || ["object", "array"].includes(parameter.type)}
                  isSelected={parameter.displayInRun}
                  onValueChange={(displayInRun) => update(index, { displayInRun })}
                >
                  {t("workflow.parameters.displayInRun")}
                </Switch>
                {parameter.type === "string" && (
                  <Switch
                    isSelected={parameter.format === "directory"}
                    onValueChange={(directory) =>
                      update(index, { format: directory ? "directory" : undefined })
                    }
                  >
                    {t("workflow.parameters.directory")}
                  </Switch>
                )}
                <Switch
                  isSelected={parameter.defaultValue != null}
                  onValueChange={(enabled) => {
                    update(index, {
                      defaultValue: enabled ? emptyParameterValue(parameter.type) : undefined,
                    });
                    report(index, true);
                  }}
                >
                  {t("workflow.parameters.hasDefault")}
                </Switch>
              </div>
              {parameter.defaultValue != null && (
                <ParameterValueField
                  label={t("workflow.parameters.defaultValue")}
                  parameter={{ ...parameter, required: true }}
                  value={parameter.defaultValue}
                  onChange={(defaultValue) => update(index, { defaultValue })}
                  onValidityChange={(valid) => report(index, valid)}
                />
              )}
            </div>
          ))}
          <Button
            size="sm"
            startContent={<AiOutlinePlus />}
            onPress={() => {
              let key = `parameter${parameters.length + 1}`;

              while (parameters.some((parameter) => parameter.key === key)) key += "_";
              onChange([
                ...parameters,
                { key, type: "string", required: false, sensitive: false, displayInRun: false },
              ]);
            }}
          >
            {t("workflow.parameters.add")}
          </Button>
          {!!invalid.size && (
            <p className="text-xs text-danger">{t("workflow.parameters.invalid")}</p>
          )}
        </div>
      </AccordionItem>
    </Accordion>
  );
}
