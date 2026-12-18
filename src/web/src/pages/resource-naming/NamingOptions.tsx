import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { interfaceLanguage, templates, type NamingPreferences } from "./namingPreferences";
import { Select } from "@/components/bakaui";
import { Button, Input } from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";
import { ResourceNamingTemplateFields } from "@/sdk/constants";

export default function NamingOptions({
  providerId,
  value,
  busy,
  onChange,
}: {
  providerId: string;
  value: NamingPreferences;
  busy: boolean;
  onChange: (values: NamingPreferences) => void;
}) {
  const { t, i18n } = useTranslation();
  const [languages, setLanguages] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const uiLanguage = interfaceLanguage(i18n.resolvedLanguage || i18n.language);
  const languageNames = new Intl.DisplayNames([uiLanguage], { type: "language" });
  function languageName(code: string) {
    try {
      return languageNames.of(code) ?? code;
    } catch {
      return code;
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    setLanguages([]);
    setFailed(false);
    if (!providerId) return;
    setLoading(true);
    BApi.resourceNaming
      .getResourceNamingLanguages(providerId, { signal: controller.signal, showErrorToast: false })
      .then(({ code, data }) => {
        if (controller.signal.aborted) return;
        if (code || !data) throw new Error();
        setLanguages(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [providerId, revision]);

  const savedLanguage =
    value.language !== "auto" && value.language !== "none" ? [value.language] : [];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start gap-3">
        <Select
          className="w-72 max-w-full"
          size="sm"
          label={t("resourceNaming.language")}
          description={t("resourceNaming.languageHint")}
          disallowEmptySelection
          isLoading={loading}
          isDisabled={busy || !providerId}
          selectedKeys={[value.language]}
          dataSource={[
            {
              value: "auto",
              label: t("resourceNaming.followLanguage", { language: languageName(uiLanguage) }),
            },
            { value: "none", label: t("resourceNaming.noTranslation") },
            ...Array.from(new Set([...languages, ...savedLanguage])).map((code) => ({
              value: code,
              label: languageName(code),
            })),
          ]}
          onSelectionChange={(keys) => {
            const language = Array.from(keys)[0];
            if (typeof language === "string") onChange({ ...value, language });
          }}
        />
        <Select
          className="w-80 max-w-full"
          size="sm"
          label={t("resourceNaming.template")}
          disallowEmptySelection
          isDisabled={busy || !providerId}
          selectedKeys={[value.preset]}
          dataSource={["default", "compact", "custom"].map((preset) => ({
            value: preset,
            label: t(`resourceNaming.template.${preset}`),
          }))}
          onSelectionChange={(keys) => {
            const preset = Array.from(keys)[0];
            if (preset === "default" || preset === "compact" || preset === "custom")
              onChange({ ...value, preset });
          }}
        />
      </div>
      {failed && (
        <div className="flex items-center gap-2 text-sm text-warning">
          <span role="status">{t("resourceNaming.languageLoadFailed")}</span>
          <Button
            intent="ghost"
            isDisabled={busy}
            size="sm"
            onPress={() => setRevision((n) => n + 1)}
          >
            {t("resourceNaming.retry")}
          </Button>
        </div>
      )}
      {value.preset === "custom" ? (
        <>
          <Input
            isDisabled={busy}
            label={t("resourceNaming.customTemplate")}
            placeholder={templates.default}
            value={value.customTemplate}
            onValueChange={(customTemplate) => onChange({ ...value, customTemplate })}
          />
          <p className="text-xs text-default-600">{t("resourceNaming.fieldHint")}</p>
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-default-600">
            {ResourceNamingTemplateFields.map((field) => (
              <div className="flex gap-1" key={field}>
                <dt>
                  <code>{`{${field}}`}</code>
                </dt>
                <dd>{t(`resourceNaming.field.${field}`)}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <code className="block break-all text-xs text-default-500">{templates[value.preset]}</code>
      )}
    </div>
  );
}
