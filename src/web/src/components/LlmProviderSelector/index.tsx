"use client";

import type { BakabaseModulesAIModelsDbAiProviderDbModel } from "@/sdk/Api";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Select } from "@/components/bakaui-next/advanced/Select";
import BApi from "@/sdk/BApi";
import { AiProviderKindLabel } from "@/sdk/constants";

type Provider = BakabaseModulesAIModelsDbAiProviderDbModel;

interface LlmProviderSelectorProps {
  "aria-label": string;
  value?: number;
  onChange?: (providerId: number | undefined) => void;
  placeholder?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * Hook returning AI providers that have the LLM capability enabled. Use this from
 * any UI that wants to pick an LLM-capable provider.
 */
export function useLlmProviders() {
  const [providers, setProviders] = useState<Provider[]>([]);

  const load = useCallback(async () => {
    const r = await BApi.ai.getAllAiProviders();

    if (!r.code && r.data) {
      setProviders(r.data.filter((p) => p.llmEnabled));
    }
  }, []);

  useEffect(() => {
    load();
  }, []);

  const providerMap = useMemo(() => {
    const m: Record<number, Provider> = {};

    for (const p of providers) {
      m[p.id] = p;
    }

    return m;
  }, [providers]);

  const getProviderLabel = useCallback(
    (providerId: number) => {
      const p = providerMap[providerId];

      if (!p) return `#${providerId}`;
      const kindLabel = AiProviderKindLabel[p.kind] ?? "";

      return `${p.name} (${kindLabel})`;
    },
    [providerMap],
  );

  return { providers, providerMap, getProviderLabel, reload: load };
}

const LlmProviderSelector = ({
  "aria-label": ariaLabel,
  value,
  onChange,
  placeholder,
  size = "sm",
  className,
}: LlmProviderSelectorProps) => {
  const { providers, getProviderLabel } = useLlmProviders();

  return (
    <div className={className} data-size={size}>
      <Select
        clearable
        label={ariaLabel}
        options={providers.map((p) => ({ value: String(p.id), label: getProviderLabel(p.id) }))}
        placeholder={placeholder}
        value={value !== undefined ? String(value) : ""}
        onValueChange={(key) => onChange?.(key ? Number(key) : undefined)}
      />
    </div>
  );
};

export default LlmProviderSelector;
