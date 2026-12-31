"use client";

import type { PluginFormFieldSchema, PluginFormSchema, PluginSelectOption } from "@/stores/plugins";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import {
  AiOutlineCheckCircle,
  AiOutlineCloseCircle,
  AiOutlineEye,
  AiOutlineEyeInvisible,
  AiOutlineLink,
  AiOutlineReload,
} from "react-icons/ai";

import {
  Button,
  Chip,
  Input,
  Select,
  Switch,
  Textarea,
  type SelectOption,
} from "@/components/bakaui-next";
import BApi from "@/sdk/BApi";
import { PluginSchemaFieldKind } from "@/stores/plugins";
import { openExternalUrl } from "@/utils/openExternalUrl";

export type PluginSchemaFormValues = Record<string, unknown>;

export interface PluginSchemaFormProps {
  pluginId: string;
  schema?: PluginFormSchema | null;
  cookieCaptureStartUrl?: string;
  /**
   * Optional controlled values. When omitted, `PluginSchemaForm` loads and saves
   * options automatically via `GET/PUT /plugins/{pluginId}/options`.
   */
  values?: PluginSchemaFormValues;
  onValuesChange?: (next: PluginSchemaFormValues) => void;
  onSaved?: (saved: PluginSchemaFormValues) => void;
  hideFooterActions?: boolean;
}

function parseDefaultValue(defaultValueJson?: string): unknown {
  if (!defaultValueJson) return undefined;
  try {
    return JSON.parse(defaultValueJson);
  } catch {
    return defaultValueJson;
  }
}

export function buildInitialSchemaValues(
  schema?: PluginFormSchema | null,
  loaded?: Record<string, unknown> | null,
): PluginSchemaFormValues {
  const result: PluginSchemaFormValues = { ...(loaded ?? {}) };

  for (const field of schema?.fields ?? []) {
    if (result[field.key] !== undefined) continue;
    const parsed = parseDefaultValue(field.defaultValueJson);

    if (parsed !== undefined) {
      result[field.key] = parsed;
      continue;
    }
    switch (field.kind) {
      case PluginSchemaFieldKind.Boolean:
        result[field.key] = false;
        break;
      case PluginSchemaFieldKind.MultiSelect:
        result[field.key] = [];
        break;
      default:
        result[field.key] = "";
        break;
    }
  }

  return result;
}

export function isFieldVisible(
  field: PluginFormFieldSchema,
  values: PluginSchemaFormValues,
): boolean {
  const rule = field.visibleWhen;

  if (!rule || !rule.field) return true;
  const current = values[rule.field];

  if (current === undefined || current === null) {
    return rule.equalsValue === "";
  }

  return String(current) === String(rule.equalsValue);
}

interface CookieState {
  status: "idle" | "loading" | "valid" | "invalid";
  accountName?: string;
  errorMessage?: string;
}

interface RemoteOptionsState {
  loading: boolean;
  failed: boolean;
  options: SelectOption[];
}

function normalizeRemoteOptions(raw: unknown): SelectOption[] {
  if (!Array.isArray(raw)) return [];

  return raw
    .map((item): SelectOption | null => {
      if (!item || typeof item !== "object") return null;
      const obj = item as Partial<PluginSelectOption> & Record<string, unknown>;
      const value = obj.value ?? obj.id ?? obj.key;
      const label = obj.label ?? obj.name ?? value;

      if (value === undefined || value === null || String(value) === "") return null;

      return {
        value: String(value),
        label: String(label ?? value),
      };
    })
    .filter((x): x is SelectOption => x !== null);
}

export default function PluginSchemaForm({
  pluginId,
  schema,
  cookieCaptureStartUrl,
  values: controlledValues,
  onValuesChange,
  onSaved,
  hideFooterActions = false,
}: PluginSchemaFormProps) {
  const { t } = useTranslation();
  const isControlled = controlledValues !== undefined;
  const [internalValues, setInternalValues] = useState<PluginSchemaFormValues>(() =>
    buildInitialSchemaValues(schema),
  );
  const [baselineValues, setBaselineValues] = useState<PluginSchemaFormValues>(() =>
    buildInitialSchemaValues(schema),
  );
  const [loading, setLoading] = useState(!isControlled);
  const [saving, setSaving] = useState(false);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [cookieStates, setCookieStates] = useState<Record<string, CookieState>>({});
  const [remoteStates, setRemoteStates] = useState<Record<string, RemoteOptionsState>>({});

  const values = isControlled ? controlledValues : internalValues;

  const setFieldValue = useCallback(
    (key: string, nextVal: unknown) => {
      const next = { ...values, [key]: nextVal };

      if (!isControlled) {
        setInternalValues(next);
      }
      onValuesChange?.(next);
      setErrors((prev) => {
        if (!prev[key]) return prev;
        const copy = { ...prev };

        delete copy[key];

        return copy;
      });
    },
    [isControlled, onValuesChange, values],
  );

  useEffect(() => {
    if (isControlled) {
      setLoading(false);

      return;
    }
    let active = true;

    setLoading(true);
    void BApi.plugins
      .getPluginOptions(pluginId)
      .then((rsp) => {
        if (!active) return;
        const raw =
          rsp.data?.options &&
          typeof rsp.data.options === "object" &&
          !Array.isArray(rsp.data.options)
            ? (rsp.data.options as Record<string, unknown>)
            : {};
        const initialized = buildInitialSchemaValues(schema, raw);

        setInternalValues(initialized);
        setBaselineValues(initialized);
      })
      .catch(() => {
        if (!active) return;
        const fallback = buildInitialSchemaValues(schema);

        setInternalValues(fallback);
        setBaselineValues(fallback);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isControlled, pluginId, schema]);

  const fetchRemoteOptions = useCallback(
    async (field: PluginFormFieldSchema) => {
      if (!field.remoteOptionsAction) return;
      setRemoteStates((prev) => ({
        ...prev,
        [field.key]: {
          loading: true,
          failed: false,
          options: prev[field.key]?.options ?? [],
        },
      }));
      try {
        const rsp = await BApi.plugins.invokePluginAction(pluginId, field.remoteOptionsAction, {
          payload: values,
        });

        if (rsp.code) {
          setRemoteStates((prev) => ({
            ...prev,
            [field.key]: {
              loading: false,
              failed: true,
              options: prev[field.key]?.options ?? [],
            },
          }));

          return;
        }
        const rawResult = rsp.data?.result;
        const list = Array.isArray(rawResult)
          ? rawResult
          : rawResult && typeof rawResult === "object" && "options" in (rawResult as object)
            ? (rawResult as { options?: unknown }).options
            : [];

        setRemoteStates((prev) => ({
          ...prev,
          [field.key]: {
            loading: false,
            failed: false,
            options: normalizeRemoteOptions(list),
          },
        }));
      } catch {
        setRemoteStates((prev) => ({
          ...prev,
          [field.key]: {
            loading: false,
            failed: true,
            options: prev[field.key]?.options ?? [],
          },
        }));
      }
    },
    [pluginId, values],
  );

  const visibleFields = useMemo(
    () => (schema?.fields ?? []).filter((field) => isFieldVisible(field, values)),
    [schema?.fields, values],
  );

  useEffect(() => {
    for (const field of visibleFields) {
      if (
        field.kind === PluginSchemaFieldKind.RemoteSelect &&
        field.remoteOptionsAction &&
        !remoteStates[field.key]
      ) {
        void fetchRemoteOptions(field);
      }
    }
  }, [fetchRemoteOptions, remoteStates, visibleFields]);

  const validateCookie = async (fieldKey: string) => {
    const cookie = String(values[fieldKey] ?? "").trim();

    if (!cookie) return;
    setCookieStates((prev) => ({ ...prev, [fieldKey]: { status: "loading" } }));
    try {
      const rsp = await BApi.plugins.validatePluginCookie(pluginId, { cookie });

      if (!rsp.code && rsp.data?.isValid) {
        setCookieStates((prev) => ({
          ...prev,
          [fieldKey]: {
            status: "valid",
            accountName: rsp.data?.accountName || undefined,
          },
        }));
      } else {
        setCookieStates((prev) => ({
          ...prev,
          [fieldKey]: {
            status: "invalid",
            errorMessage: rsp.data?.errorMessage || rsp.message || undefined,
          },
        }));
      }
    } catch {
      setCookieStates((prev) => ({
        ...prev,
        [fieldKey]: { status: "invalid" },
      }));
    }
  };

  const validateRequired = (): boolean => {
    const nextErrors: Record<string, string> = {};

    for (const field of visibleFields) {
      if (!field.required) continue;
      const val = values[field.key];
      const isEmpty =
        val === undefined ||
        val === null ||
        (typeof val === "string" && val.trim() === "") ||
        (Array.isArray(val) && val.length === 0);

      if (isEmpty) {
        nextErrors[field.key] = t("plugins.schemaForm.requiredError", { label: field.label });
      }
    }
    setErrors(nextErrors);

    return Object.keys(nextErrors).length === 0;
  };

  const handleSave = async () => {
    if (!validateRequired()) return;
    setSaving(true);
    try {
      const payload: PluginSchemaFormValues = { ...values };

      for (const field of schema?.fields ?? []) {
        if (field.kind === PluginSchemaFieldKind.Number) {
          const raw = payload[field.key];

          if (typeof raw === "string" && raw.trim() !== "") {
            const num = Number(raw);

            if (Number.isFinite(num)) payload[field.key] = num;
          }
        }
      }
      const rsp = await BApi.plugins.putPluginOptions(pluginId, { options: payload });

      if (!rsp.code) {
        toast.success(t("plugins.schemaForm.saved"));
        setBaselineValues(payload);
        if (!isControlled) setInternalValues(payload);
        onSaved?.(payload);
      }
    } finally {
      setSaving(false);
    }
  };

  const isDirty = useMemo(
    () => JSON.stringify(values) !== JSON.stringify(baselineValues),
    [baselineValues, values],
  );

  if (loading) {
    return (
      <p className="py-4 text-sm text-default-500" role="status">
        {t("plugins.schemaForm.loading")}
      </p>
    );
  }

  if (!schema || schema.fields.length === 0) {
    return (
      <p className="py-4 text-sm text-default-500" role="status">
        {t("plugins.schemaForm.empty")}
      </p>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid={`plugin-schema-form-${pluginId}`}>
      {schema.title && <h3 className="text-sm font-semibold">{schema.title}</h3>}

      <div className="flex min-w-0 flex-col gap-3.5">
        {visibleFields.map((field) => {
          const rawValue = values[field.key];
          const fieldError = errors[field.key];

          switch (field.kind) {
            case PluginSchemaFieldKind.Boolean:
              return (
                <div
                  key={field.key}
                  className="bk-page-surface flex items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{field.label}</div>
                    {field.description && (
                      <p className="mt-0.5 text-xs text-default-500">{field.description}</p>
                    )}
                  </div>
                  <Switch
                    aria-label={field.label}
                    isSelected={Boolean(rawValue)}
                    onValueChange={(checked) => setFieldValue(field.key, checked)}
                  />
                </div>
              );

            case PluginSchemaFieldKind.Secret: {
              const revealed = Boolean(revealedSecrets[field.key]);

              return (
                <Input
                  key={field.key}
                  description={field.description}
                  endContent={
                    <Button
                      iconOnly
                      aria-label={
                        t(
                          revealed
                            ? "plugins.schemaForm.secretHide"
                            : "plugins.schemaForm.secretShow",
                        ) +
                        " " +
                        field.label
                      }
                      intent="ghost"
                      size="sm"
                      onPress={() =>
                        setRevealedSecrets((prev) => ({ ...prev, [field.key]: !revealed }))
                      }
                    >
                      {revealed ? <AiOutlineEyeInvisible /> : <AiOutlineEye />}
                    </Button>
                  }
                  errorMessage={fieldError}
                  isRequired={field.required}
                  label={field.label}
                  placeholder={field.placeholder}
                  type={revealed ? "text" : "password"}
                  value={String(rawValue ?? "")}
                  onValueChange={(v) => setFieldValue(field.key, v)}
                />
              );
            }

            case PluginSchemaFieldKind.Number:
              return (
                <Input
                  key={field.key}
                  description={field.description}
                  errorMessage={fieldError}
                  isRequired={field.required}
                  label={field.label}
                  placeholder={field.placeholder}
                  type="number"
                  value={rawValue === undefined || rawValue === null ? "" : String(rawValue)}
                  onValueChange={(v) => setFieldValue(field.key, v.trim() === "" ? "" : Number(v))}
                />
              );

            case PluginSchemaFieldKind.Select: {
              const selectOpts: SelectOption[] = (field.options ?? [])
                .filter((o) => o.value !== "")
                .map((o) => ({ value: o.value, label: o.label }));

              return (
                <Select
                  key={field.key}
                  clearable={!field.required}
                  description={field.description}
                  error={fieldError}
                  isRequired={field.required}
                  label={field.label}
                  options={selectOpts}
                  placeholder={field.placeholder}
                  value={String(rawValue ?? "")}
                  onValueChange={(v) => setFieldValue(field.key, v)}
                />
              );
            }

            case PluginSchemaFieldKind.MultiSelect: {
              const multiOpts: SelectOption[] = (field.options ?? [])
                .filter((o) => o.value !== "")
                .map((o) => ({ value: o.value, label: o.label }));
              const selectedList = Array.isArray(rawValue) ? rawValue.map(String) : [];

              return (
                <Select
                  key={field.key}
                  clearable
                  multiple
                  description={field.description}
                  error={fieldError}
                  isRequired={field.required}
                  label={field.label}
                  options={multiOpts}
                  placeholder={field.placeholder}
                  value={selectedList}
                  onValueChange={(vals) => setFieldValue(field.key, vals)}
                />
              );
            }

            case PluginSchemaFieldKind.RemoteSelect: {
              const remote = remoteStates[field.key];
              const staticFallback: SelectOption[] = (field.options ?? [])
                .filter((o) => o.value !== "")
                .map((o) => ({ value: o.value, label: o.label }));
              const options = remote && remote.options.length > 0 ? remote.options : staticFallback;

              return (
                <div key={field.key} className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Select
                      clearable={!field.required}
                      description={field.description}
                      error={
                        fieldError ??
                        (remote?.failed ? t("plugins.schemaForm.remoteFailed") : undefined)
                      }
                      isDisabled={remote?.loading}
                      isRequired={field.required}
                      label={field.label}
                      options={options}
                      placeholder={field.placeholder}
                      value={String(rawValue ?? "")}
                      onValueChange={(v) => setFieldValue(field.key, v)}
                    />
                  </div>
                  <Button
                    iconOnly
                    aria-label={t("plugins.schemaForm.remoteReload") + " " + field.label}
                    intent="secondary"
                    isLoading={remote?.loading}
                    size="sm"
                    onPress={() => void fetchRemoteOptions(field)}
                  >
                    <AiOutlineReload />
                  </Button>
                </div>
              );
            }

            case PluginSchemaFieldKind.CookieCapture: {
              const cookieState = cookieStates[field.key];
              const loginUrl = field.cookieCaptureUrl || cookieCaptureStartUrl;
              const cookieText = String(rawValue ?? "");

              return (
                <div key={field.key} className="flex flex-col gap-2">
                  <Textarea
                    description={field.description}
                    errorMessage={fieldError}
                    isRequired={field.required}
                    label={field.label}
                    maxRows={5}
                    minRows={2}
                    placeholder={field.placeholder}
                    value={cookieText}
                    onValueChange={(v) => {
                      setFieldValue(field.key, v);
                      setCookieStates((prev) => ({
                        ...prev,
                        [field.key]: { status: "idle" },
                      }));
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      intent="secondary"
                      isDisabled={!cookieText.trim()}
                      isLoading={cookieState?.status === "loading"}
                      size="sm"
                      onPress={() => void validateCookie(field.key)}
                    >
                      {t("plugins.schemaForm.validateCookie")}
                    </Button>
                    {loginUrl && (
                      <Button
                        intent="ghost"
                        size="sm"
                        startContent={<AiOutlineLink />}
                        onPress={() => openExternalUrl(loginUrl)}
                      >
                        {t("plugins.schemaForm.openLoginPage")}
                      </Button>
                    )}
                    {cookieState?.status === "valid" && (
                      <Chip tone="success">
                        <span className="inline-flex items-center gap-1">
                          <AiOutlineCheckCircle aria-hidden />
                          {cookieState.accountName
                            ? t("plugins.schemaForm.cookieValidAccount", {
                                account: cookieState.accountName,
                              })
                            : t("plugins.schemaForm.cookieValid")}
                        </span>
                      </Chip>
                    )}
                    {cookieState?.status === "invalid" && (
                      <Chip tone="danger">
                        <span className="inline-flex items-center gap-1">
                          <AiOutlineCloseCircle aria-hidden />
                          {cookieState.errorMessage || t("plugins.schemaForm.cookieInvalid")}
                        </span>
                      </Chip>
                    )}
                  </div>
                </div>
              );
            }

            case PluginSchemaFieldKind.NamingTemplate:
              return (
                <Input
                  key={field.key}
                  className="font-mono"
                  description={field.description}
                  errorMessage={fieldError}
                  isRequired={field.required}
                  label={field.label}
                  placeholder={field.placeholder}
                  value={String(rawValue ?? "")}
                  onValueChange={(v) => setFieldValue(field.key, v)}
                />
              );

            case PluginSchemaFieldKind.Text:
            default:
              return (
                <Input
                  key={field.key}
                  description={field.description}
                  errorMessage={fieldError}
                  isRequired={field.required}
                  label={field.label}
                  placeholder={field.placeholder}
                  value={String(rawValue ?? "")}
                  onValueChange={(v) => setFieldValue(field.key, v)}
                />
              );
          }
        })}
      </div>

      {!hideFooterActions && !isControlled && (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button
            intent="ghost"
            isDisabled={!isDirty || saving}
            size="sm"
            onPress={() => {
              setInternalValues(baselineValues);
              setErrors({});
            }}
          >
            {t("plugins.schemaForm.reset")}
          </Button>
          <Button
            intent="primary"
            isDisabled={!isDirty}
            isLoading={saving}
            size="sm"
            onPress={() => void handleSave()}
          >
            {t("plugins.schemaForm.save")}
          </Button>
        </div>
      )}
    </div>
  );
}
