"use client";

import type { IProperty } from "@/components/Property/models";
import type { ResourceSource } from "@/sdk/constants";
import type { ReservedProperty } from "@/sdk/constants";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Divider, Spinner } from "@heroui/react";
import { AiOutlineDelete, AiOutlinePlus, AiOutlineSync } from "react-icons/ai";

import { Button, Input } from "@/components/bakaui-next/base";
import { toast } from "@/components/bakaui";
import { PropertyPool, ResourceSourceLabel } from "@/sdk/constants";
import PropertySelector from "@/components/PropertySelector";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import ConfirmModal from "@/components/ConfirmModal";
import BriefProperty from "@/components/Chips/Property/BriefProperty";
import BApi from "@/sdk/BApi";
import envConfig from "@/config/env";

type SourceMetadataMapping = {
  id?: number;
  source: ResourceSource;
  metadataField: string;
  targetPool: PropertyPool;
  targetPropertyId: number;
};

type PredefinedField = {
  name: string;
  valueType: number;
  recommendedReservedProperty?: ReservedProperty;
};

interface Props {
  source: ResourceSource;
}

async function fetchApi<T>(path: string, options?: RequestInit): Promise<T> {
  const endpoint = envConfig.apiEndpoint || "";
  const res = await fetch(`${endpoint}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  return res.json();
}

export default function MetadataMappingPanel({ source }: Props) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  const [predefinedFields, setPredefinedFields] = useState<PredefinedField[]>([]);
  const [mappings, setMappings] = useState<SourceMetadataMapping[]>([]);
  const [properties, setProperties] = useState<Record<string, IProperty>>({});
  const [reservedPropsById, setReservedPropsById] = useState<Record<number, IProperty>>({});
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [newFieldName, setNewFieldName] = useState("");

  const saveTimeoutRef = useRef<any>();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [fieldsRes, mappingsRes, reservedPropsRes, customPropsRes] = await Promise.all([
        fetchApi<any>(`/source/${source}/metadata-mapping/predefined-fields`),
        fetchApi<any>(`/source/${source}/metadata-mapping`),
        BApi.property.getPropertiesByPool(PropertyPool.Reserved),
        BApi.property.getPropertiesByPool(PropertyPool.Custom),
      ]);

      setPredefinedFields(fieldsRes?.data ?? []);
      const loadedMappings: SourceMetadataMapping[] = mappingsRes?.data ?? [];

      setMappings(loadedMappings);

      const reservedProps: IProperty[] = (reservedPropsRes?.data as any[]) ?? [];
      const reservedById: Record<number, IProperty> = {};

      for (const p of reservedProps) {
        if (p.id != null) reservedById[p.id] = p;
      }
      setReservedPropsById(reservedById);

      // Build property lookup from loaded mappings
      const allProps: IProperty[] = [...reservedProps, ...((customPropsRes?.data as any[]) ?? [])];
      const propMap: Record<string, IProperty> = {};

      for (const m of loadedMappings) {
        const found = allProps.find((p) => p.id === m.targetPropertyId && p.pool === m.targetPool);

        if (found) {
          propMap[m.metadataField] = found;
        }
      }
      setProperties(propMap);
    } finally {
      setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    load();
  }, [load]);

  const predefinedFieldNames = new Set(predefinedFields.map((f) => f.name));
  const customMappings = mappings.filter((m) => !predefinedFieldNames.has(m.metadataField));

  const saveMappings = useCallback(
    (updated: SourceMetadataMapping[]) => {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        fetchApi(`/source/${source}/metadata-mapping`, {
          method: "PUT",
          body: JSON.stringify(updated),
        });
      }, 300);
    },
    [source],
  );

  const getMappingForField = (fieldName: string) =>
    mappings.find((m) => m.metadataField === fieldName);

  const setPropertyForField = (fieldName: string, property: IProperty) => {
    const existing = getMappingForField(fieldName);
    let updated: SourceMetadataMapping[];

    if (existing) {
      updated = mappings.map((m) =>
        m.metadataField === fieldName
          ? { ...m, targetPool: property.pool!, targetPropertyId: property.id! }
          : m,
      );
    } else {
      updated = [
        ...mappings,
        {
          source,
          metadataField: fieldName,
          targetPool: property.pool!,
          targetPropertyId: property.id!,
        },
      ];
    }
    setMappings(updated);
    setProperties((prev) => ({ ...prev, [fieldName]: property }));
    saveMappings(updated);
  };

  const removeMapping = (fieldName: string) => {
    const updated = mappings.filter((m) => m.metadataField !== fieldName);

    setMappings(updated);
    setProperties((prev) => {
      const next = { ...prev };

      delete next[fieldName];

      return next;
    });
    saveMappings(updated);
  };

  const handleReapply = () => {
    createPortal(ConfirmModal, {
      title: t<string>("resourceSource.metadataMapping.reapplyConfirm"),
      message: t<string>("resourceSource.metadataMapping.reapplyConfirm"),
      onConfirm: async () => {
        setApplying(true);
        try {
          await fetchApi(`/source/${source}/metadata-mapping/apply-all`, { method: "POST" });
          toast.success(t<string>("resourceSource.metadataMapping.reapplyStarted"));
        } finally {
          setApplying(false);
        }
      },
    });
  };

  const openPropertySelector = (onSelect: (p: IProperty) => void) => {
    createPortal(PropertySelector, {
      v2: true,
      pool: PropertyPool.Reserved | PropertyPool.Custom,
      multiple: false,
      onSubmit: async (selection: IProperty[]) => {
        if (selection[0]) onSelect(selection[0]);
      },
    });
  };

  const handleAddCustomMapping = (property: IProperty) => {
    const fieldName = newFieldName.trim();

    if (!fieldName || mappings.some((m) => m.metadataField === fieldName)) return;
    setPropertyForField(fieldName, property);
    setNewFieldName("");
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner size="sm" />
      </div>
    );
  }

  const sourceName = ResourceSourceLabel[source];

  const getFieldDisplayName = (fieldName: string, isPredefined: boolean) => {
    if (!isPredefined) return fieldName;
    const key = `metadataField.${sourceName}.${fieldName}`;
    const translated = t(key);

    return translated !== key ? translated : fieldName;
  };

  const renderMappingRow = (
    fieldName: string,
    isPredefined: boolean,
    recommendedReservedProperty?: ReservedProperty,
  ) => {
    const mapping = getMappingForField(fieldName);
    const cachedProp = properties[fieldName];
    const displayName = getFieldDisplayName(fieldName, isPredefined);
    const recommendedProp =
      !mapping && recommendedReservedProperty != null
        ? reservedPropsById[recommendedReservedProperty]
        : undefined;

    return (
      <div
        key={fieldName}
        className="flex items-center gap-2 border-small border-default-200 rounded-lg px-3 py-2"
      >
        <code
          className={`text-xs px-2 py-1 rounded min-w-[100px] ${isPredefined ? "bg-primary-50 text-primary-700" : "bg-default-100"}`}
          title={isPredefined && displayName !== fieldName ? fieldName : undefined}
        >
          {displayName}
        </code>
        <span className="text-default-400">&rarr;</span>
        <Button
          className="min-w-0 flex-1 justify-start"
          intent={mapping ? "ghost" : "secondary"}
          size="sm"
          onPress={() => openPropertySelector((p) => setPropertyForField(fieldName, p))}
        >
          {mapping && cachedProp ? (
            <BriefProperty property={cachedProp} />
          ) : mapping ? (
            `${mapping.targetPool}:${mapping.targetPropertyId}`
          ) : recommendedProp ? (
            <span className="flex items-center gap-1.5">
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-default-100 text-default-500">
                {t("resourceSource.metadataMapping.recommended")}
              </span>
              <span className="opacity-70">
                <BriefProperty property={recommendedProp} />
              </span>
            </span>
          ) : (
            <span className="text-default-400">
              {t("resourceSource.metadataMapping.notConfigured")}
            </span>
          )}
        </Button>
        {mapping && (
          <Button
            iconOnly
            aria-label={t("common.action.delete") + " " + fieldName}
            intent="danger"
            size="sm"
            onPress={() => removeMapping(fieldName)}
          >
            <AiOutlineDelete />
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-default-400">{t("resourceSource.metadataMapping.description")}</p>

      {predefinedFields.length > 0 && (
        <div className="space-y-2">
          {predefinedFields.map((field) =>
            renderMappingRow(field.name, true, field.recommendedReservedProperty),
          )}
        </div>
      )}

      {customMappings.length > 0 && (
        <>
          <Divider />
          <div className="space-y-2">
            <span className="text-xs text-default-500">
              {t("resourceSource.metadataMapping.customFields")}
            </span>
            {customMappings.map((m) => renderMappingRow(m.metadataField, false))}
          </div>
        </>
      )}

      <Divider />
      <div className="flex items-center gap-2">
        <Input
          aria-label={t("resourceSource.metadataMapping.fieldPlaceholder")}
          className="flex-1"
          placeholder={t("resourceSource.metadataMapping.fieldPlaceholder")}
          value={newFieldName}
          onKeyDown={(e) => {
            if (e.key === "Enter" && newFieldName.trim()) {
              openPropertySelector((p) => handleAddCustomMapping(p));
            }
          }}
          onValueChange={setNewFieldName}
        />
        <Button
          intent="secondary"
          isDisabled={!newFieldName.trim()}
          size="sm"
          startContent={<AiOutlinePlus />}
          onPress={() => openPropertySelector((p) => handleAddCustomMapping(p))}
        >
          {t("resourceSource.metadataMapping.add")}
        </Button>
      </div>

      <div className="flex justify-end">
        <Button
          intent="secondary"
          isDisabled={mappings.length === 0}
          isLoading={applying}
          size="sm"
          startContent={<AiOutlineSync />}
          onPress={handleReapply}
        >
          {t("resourceSource.metadataMapping.reapply")}
        </Button>
      </div>
    </div>
  );
}
