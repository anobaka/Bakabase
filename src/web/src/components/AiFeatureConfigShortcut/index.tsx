"use client";

import type {
  BakabaseModulesAIModelsDbAiFeatureConfigDbModel,
  BakabaseModulesAIModelsDbAiProviderDbModel,
  BakabaseModulesAIModelsDomainLlmModelInfo,
} from "@/sdk/Api";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineSetting, AiOutlineWarning } from "react-icons/ai";

import { toast, Select, Popover, Autocomplete, AutocompleteItem } from "@/components/bakaui";
import { Button, Input, RadioGroup } from "@/components/bakaui-next/base";
import "./shortcut.scss";
import BApi from "@/sdk/BApi";
import { AiFeature, AiFeatureLabel } from "@/sdk/constants";

type FeatureConfig = BakabaseModulesAIModelsDbAiFeatureConfigDbModel;
type LlmProviderConfig = BakabaseModulesAIModelsDbAiProviderDbModel;
type LlmModelInfo = BakabaseModulesAIModelsDomainLlmModelInfo;

type ConfigMode = "default" | "custom";

type Props = {
  feature: AiFeature;
  label?: string | boolean;
  onChange?: () => void;
};

const configToEditing = (cfg: FeatureConfig | null): Partial<FeatureConfig> =>
  cfg
    ? {
        providerConfigId: cfg.providerConfigId,
        modelId: cfg.modelId,
        temperature: cfg.temperature,
        maxTokens: cfg.maxTokens,
        topP: cfg.topP,
      }
    : {};

const AiFeatureConfigShortcut = ({ feature, label, onChange }: Props) => {
  const { t } = useTranslation();
  const resolvedLabel = label === false ? null : label || t<string>("resource.ai.modelConfig");
  const isDefault = feature === AiFeature.Default;

  const [featureConfig, setFeatureConfig] = useState<FeatureConfig | null>(null);
  const [defaultConfig, setDefaultConfig] = useState<FeatureConfig | null>(null);
  const [providers, setProviders] = useState<LlmProviderConfig[]>([]);
  const [models, setModels] = useState<LlmModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [editing, setEditing] = useState<Partial<FeatureConfig>>({});
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<ConfigMode>("default");

  const loadFeatureConfig = useCallback(async () => {
    const r = await BApi.ai.getAiFeatureConfig(feature);

    if (!r.code) {
      const cfg = r.data ?? null;

      setFeatureConfig(cfg);
      if (!isDefault) {
        // If no config or useDefault is true, use default mode
        setMode(!cfg || cfg.useDefault ? "default" : "custom");
      }
    }
  }, [feature, isDefault]);

  const loadDefaultConfig = useCallback(async () => {
    const r = await BApi.ai.getAiFeatureConfig(AiFeature.Default);

    if (!r.code) {
      setDefaultConfig(r.data ?? null);
    }
  }, []);

  const loadProviders = useCallback(async () => {
    const r = await BApi.ai.getAllAiProviders();

    if (!r.code && r.data) {
      // Filter to LLM-capable providers only — feature configs reference LLM models.
      r.data = r.data.filter((p) => p.llmEnabled);
    }
    if (!r.code && r.data) {
      setProviders(r.data.filter((p) => p.isEnabled));
    }
  }, []);

  const loadModels = useCallback(async (providerId: number) => {
    setLoadingModels(true);
    try {
      const r = await BApi.ai.getAiProviderLlmModels(providerId);

      if (!r.code && r.data) {
        setModels(r.data);
      }
    } finally {
      setLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    loadFeatureConfig();
    loadProviders();
    if (!isDefault) {
      loadDefaultConfig();
    }
  }, [feature]);

  useEffect(() => {
    if (isOpen) {
      loadProviders();
    }
  }, [isOpen]);

  // Sync editing state when mode or source configs change
  useEffect(() => {
    if (isDefault) {
      setEditing(configToEditing(featureConfig));
    } else {
      setEditing(configToEditing(mode === "custom" ? featureConfig : defaultConfig));
    }
  }, [mode, featureConfig, defaultConfig, isDefault]);

  useEffect(() => {
    if (editing.providerConfigId) {
      loadModels(editing.providerConfigId);
    } else {
      setModels([]);
    }
  }, [editing.providerConfigId]);

  const handleSave = async () => {
    if (!isDefault && mode === "default") {
      // In default mode: save editing to the Default feature config,
      // and save the feature config with useDefault=true (preserving custom settings)
      const defaultSave = BApi.ai.saveAiFeatureConfig(AiFeature.Default, {
        useDefault: false,
        providerConfigId: editing.providerConfigId,
        modelId: editing.modelId,
        temperature: editing.temperature,
        maxTokens: editing.maxTokens,
        topP: editing.topP,
      });
      // Mark the feature as "use default" — preserve its existing custom config values
      const featureSave = BApi.ai.saveAiFeatureConfig(feature, {
        useDefault: true,
        providerConfigId: featureConfig?.providerConfigId,
        modelId: featureConfig?.modelId,
        temperature: featureConfig?.temperature,
        maxTokens: featureConfig?.maxTokens,
        topP: featureConfig?.topP,
      });
      const [dr, fr] = await Promise.all([defaultSave, featureSave]);

      if (!dr.code && !fr.code) {
        setDefaultConfig(dr.data ?? null);
        setFeatureConfig(fr.data ?? null);
        toast.success(t<string>("common.success.saved"));
        setIsOpen(false);
        onChange?.();
      }
    } else {
      // Default feature or custom mode: save directly
      const r = await BApi.ai.saveAiFeatureConfig(feature, {
        useDefault: false,
        providerConfigId: editing.providerConfigId,
        modelId: editing.modelId,
        temperature: editing.temperature,
        maxTokens: editing.maxTokens,
        topP: editing.topP,
      });

      if (!r.code) {
        setFeatureConfig(r.data ?? null);
        if (isDefault) setDefaultConfig(r.data ?? null);
        toast.success(t<string>("common.success.saved"));
        setIsOpen(false);
        onChange?.();
      }
    }
  };

  const handleClear = async () => {
    const r = await BApi.ai.deleteAiFeatureConfig(feature);

    if (!r.code) {
      toast.success(t<string>("common.success.saved"));
      setFeatureConfig(null);
      if (isDefault) {
        setDefaultConfig(null);
      } else {
        setMode("default");
      }
      setIsOpen(false);
      onChange?.();
    }
  };

  // Status label reflects the feature's effective config
  const effectivelyUsingDefault = !isDefault && (!featureConfig || featureConfig.useDefault);
  const displayConfig = effectivelyUsingDefault ? defaultConfig : featureConfig;
  const providerName = displayConfig?.providerConfigId
    ? providers.find((p) => p.id === displayConfig.providerConfigId)?.name
    : null;

  const isUnconfigured = !displayConfig?.providerConfigId;
  const statusLabel = !isUnconfigured
    ? (effectivelyUsingDefault ? `${t<string>("configuration.ai.feature.useDefault")}: ` : "") +
      `${providerName ?? displayConfig!.providerConfigId} / ${displayConfig!.modelId ?? ""}`
    : feature === AiFeature.Default
      ? t<string>("configuration.ai.feature.notConfigured")
      : t<string>("configuration.ai.feature.useDefault");

  const renderConfigForm = () => (
    <>
      <Select
        dataSource={providers.map((p) => ({
          label: p.name,
          value: String(p.id),
        }))}
        label={t<string>("configuration.ai.feature.provider")}
        labelPlacement="outside-top"
        selectedKeys={editing.providerConfigId ? [String(editing.providerConfigId)] : undefined}
        size="sm"
        onSelectionChange={(keys) => {
          const arr = Array.from(keys);

          if (arr.length > 0) {
            setEditing({
              ...editing,
              providerConfigId: Number(arr[0]),
              modelId: undefined,
            });
          }
        }}
      />

      <Autocomplete
        defaultItems={models.map((m) => ({
          label: m.displayName ?? m.modelId ?? "",
          value: m.modelId ?? "",
        }))}
        isLoading={loadingModels}
        label={t<string>("configuration.ai.feature.model")}
        labelPlacement="outside-top"
        selectedKey={editing.modelId ?? null}
        size="sm"
        onSelectionChange={(key) => {
          if (key != null) {
            setEditing({ ...editing, modelId: String(key) });
          }
        }}
      >
        {(item) => <AutocompleteItem key={item.value}>{item.label}</AutocompleteItem>}
      </Autocomplete>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Input
          label={t<string>("configuration.ai.feature.temperature")}
          max={2}
          min={0}
          step={0.1}
          type="number"
          value={editing.temperature != null ? String(editing.temperature) : ""}
          onValueChange={(v) => setEditing({ ...editing, temperature: v ? Number(v) : undefined })}
        />

        <Input
          label={t<string>("configuration.ai.feature.maxTokens")}
          min={1}
          step={1}
          type="number"
          value={editing.maxTokens != null ? String(editing.maxTokens) : ""}
          onValueChange={(v) => setEditing({ ...editing, maxTokens: v ? Number(v) : undefined })}
        />
      </div>
    </>
  );

  return (
    <div className="ai-model-shortcut">
      {resolvedLabel && <span className="text-sm text-[var(--bk-muted)]">{resolvedLabel}</span>}
      <Popover
        placement="bottom"
        trigger={
          <Button
            className="ai-model-trigger"
            size="sm"
            startContent={
              isUnconfigured ? (
                <AiOutlineWarning aria-hidden className="text-lg text-[var(--bk-warning)]" />
              ) : (
                <AiOutlineSetting aria-hidden className="text-lg" />
              )
            }
            title={statusLabel}
          >
            <span className="truncate text-xs">{statusLabel}</span>
          </Button>
        }
        visible={isOpen}
        onOpenChange={setIsOpen}
      >
        <div className="ai-model-settings">
          {isDefault ? (
            <div className="text-sm font-medium">
              {t<string>(`configuration.ai.feature.${AiFeatureLabel[feature]}`)}
            </div>
          ) : (
            <RadioGroup
              label={t<string>(`configuration.ai.feature.${AiFeatureLabel[feature]}`)}
              options={[
                { label: t<string>("configuration.ai.feature.useDefault"), value: "default" },
                { label: t<string>("configuration.ai.feature.useCustom"), value: "custom" },
              ]}
              orientation="horizontal"
              value={mode}
              onValueChange={(v) => setMode(v as ConfigMode)}
            />
          )}

          {!isDefault && mode === "default" && (
            <div className="flex items-start gap-1.5 bg-[var(--bk-raised)] text-[var(--bk-warning)] rounded p-2 text-xs">
              <AiOutlineWarning className="text-sm mt-0.5 shrink-0" />
              <span>{t<string>("configuration.ai.feature.defaultConfigWarning")}</span>
            </div>
          )}

          {renderConfigForm()}

          <div className="flex gap-2 justify-end">
            {(isDefault || mode === "custom") && (
              <Button size="sm" onPress={handleClear}>
                {t<string>("common.action.clear")}
              </Button>
            )}
            <Button intent="primary" size="sm" onPress={handleSave}>
              {t<string>("common.action.save")}
            </Button>
          </div>
        </div>
      </Popover>
    </div>
  );
};

AiFeatureConfigShortcut.displayName = "AiFeatureConfigShortcut";

export default AiFeatureConfigShortcut;
