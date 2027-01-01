import type { PluginFormSchema, PluginUiDescriptor } from "@/stores/plugins";
import type { PluginEditor, PluginField } from "./contributions";

import { useTranslation } from "react-i18next";

import PluginSchemaForm, { buildInitialSchemaValues, isFieldVisible } from "./PluginSchemaForm";

import { PluginSchemaFieldKind } from "@/stores/plugins";

type Values = Record<string, unknown>;

const present = (value: unknown) =>
  typeof value === "string"
    ? value.trim() !== ""
    : Array.isArray(value)
      ? value.length > 0
      : value != null;

function isField(value: unknown): value is PluginField {
  if (!value || typeof value !== "object") return false;
  const field = value as PluginField;

  return (
    typeof field.key === "string" &&
    field.key.length > 0 &&
    !["__proto__", "constructor", "prototype"].includes(field.key) &&
    typeof field.label === "string" &&
    typeof field.kind === "number" &&
    [
      field.labelZh,
      field.description,
      field.descriptionZh,
      field.placeholder,
      field.placeholderZh,
      field.defaultValueJson,
    ].every((text) => text == null || typeof text === "string") &&
    [field.minimum, field.maximum].every((limit) => limit == null || Number.isFinite(limit)) &&
    Object.values(PluginSchemaFieldKind).includes(field.kind) &&
    (field.visibleWhen == null ||
      (typeof field.visibleWhen.field === "string" &&
        typeof field.visibleWhen.equalsValue === "string")) &&
    (field.options == null ||
      (Array.isArray(field.options) &&
        field.options.every(
          (option) =>
            typeof option?.value === "string" &&
            typeof option.label === "string" &&
            (!("labelZh" in option) || typeof option.labelZh === "string"),
        )))
  );
}

export function buildContributedEditor(
  plugin: PluginUiDescriptor,
  manifest: PluginEditor | undefined,
  fallback?: PluginFormSchema,
) {
  const fields: PluginField[] = manifest?.fields ?? fallback?.fields ?? [];

  if (
    !Array.isArray(fields) ||
    !fields.every(isField) ||
    new Set(fields.map((item) => item.key)).size !== fields.length
  )
    return undefined;

  const defaults = () => buildInitialSchemaValues({ fields });
  const parse = (json: string): Values => {
    try {
      const data: unknown = JSON.parse(json);

      return data && typeof data === "object" && !Array.isArray(data)
        ? { ...defaults(), ...data }
        : defaults();
    } catch {
      return defaults();
    }
  };

  const valid = (values: Values) =>
    fields.every((field) => {
      if (!isFieldVisible(field, values)) return true;
      const v = values[field.key];

      if (!present(v)) return !field.required;
      if (field.kind === PluginSchemaFieldKind.Number) {
        return (
          typeof v === "number" &&
          Number.isFinite(v) &&
          v >= (field.minimum ?? -Infinity) &&
          v <= (field.maximum ?? Infinity)
        );
      }
      if (field.kind === PluginSchemaFieldKind.Select)
        return field.options?.some((o) => o.value === v) ?? false;
      if (field.key === "url") {
        try {
          return ["https:", "http:"].includes(new URL(String(v)).protocol);
        } catch {
          return false;
        }
      }

      return true;
    });

  const serialize = (values: Values) => {
    const next = { ...values };

    for (const field of fields) {
      const v = values[field.key];

      if (field.csv && typeof v === "string") {
        next[field.key] = v
          .split(/[,，]/)
          .map((k) => k.trim())
          .filter(Boolean);
      }
    }

    return JSON.stringify(next);
  };

  function Form({ value, onChange }: { value: Values; onChange: (v: Values) => void }) {
    const { t, i18n } = useTranslation();

    if (!fields.length) {
      return (
        <span className="text-xs text-default-500">
          {t(
            manifest && !manifest.category
              ? "subscription.provider.platformHolding.hint"
              : "plugins.schemaForm.empty",
          )}
        </span>
      );
    }
    const cn = i18n?.language === "cn" || i18n?.language?.startsWith("zh");
    const schema: PluginFormSchema = {
      fields: cn
        ? fields.map((f) => ({
            ...f,
            label: f.labelZh ?? f.label,
            description: f.descriptionZh ?? f.description,
            placeholder: f.placeholderZh ?? f.placeholder,
            options: f.options?.map((o: { label: string; value: string; labelZh?: string }) => ({
              ...o,
              label: o.labelZh ?? o.label,
            })),
          }))
        : fields,
    };

    return (
      <PluginSchemaForm
        hideFooterActions
        pluginId={plugin.id}
        schema={schema}
        values={value}
        onValuesChange={onChange}
      />
    );
  }

  const summary = (values: Values) => {
    const parts = fields.flatMap((field) => {
      const v = values[field.key];

      if (
        !present(v) ||
        !isFieldVisible(field, values) ||
        field.kind === PluginSchemaFieldKind.Secret ||
        field.kind === PluginSchemaFieldKind.CookieCapture
      )
        return [];
      if (Array.isArray(v)) return [v.join(", ")];
      if (typeof v === "string")
        return [field.options?.find((option) => option.value === v)?.label || v];
      if (typeof v === "number") return [String(v)];

      return [];
    });

    return parts.length ? (
      <span className="truncate text-xs text-default-500">{parts.join(" · ")}</span>
    ) : null;
  };

  return { defaults, parse, valid, serialize, Form, summary };
}
