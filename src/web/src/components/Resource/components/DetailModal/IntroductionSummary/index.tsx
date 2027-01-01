"use client";

import type { Resource } from "@/core/models/Resource";

import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { EditOutlined, FileTextOutlined } from "@ant-design/icons";
import { Drawer, DrawerBody, DrawerContent, DrawerHeader } from "@heroui/react";

import { useValueScopePriority } from "@/components/Property/ScopePriority/useScopePriority";

import { createScopePreferenceLookup, resolveScopedValue } from "@/core/models/Resource";
import { PropertyPool, ReservedProperty } from "@/sdk/constants";
import { IntroductionBlock } from "@/components/ResourceDetailLayoutEditor/IntroductionBlock";
import { Button, Textarea } from "@/components/bakaui-next/base";
import { useResourceApi } from "@/features/management/resourceContext";
import { serializeStandardValue } from "@/components/StandardValue";
import { StandardValueType } from "@/sdk/constants";

interface Props {
  resource: Resource;
  gridHeight: number;
  autoExpand?: boolean;
  onReload?: () => void;
}

const contentClassName =
  "whitespace-pre-line break-words [&_a]:text-primary [&_a]:underline [&_img]:max-w-full [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0";

const IntroductionSummary = ({ resource, onReload, gridHeight, autoExpand }: Props) => {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const { forProperty: priorityFor, hiddenScopes } = useValueScopePriority();
  const introduction = useMemo(() => {
    const property = resource.properties?.[PropertyPool.Reserved]?.[ReservedProperty.Introduction];
    const preferenceFor = createScopePreferenceLookup(resource.scopePreferences);
    const value = resolveScopedValue(
      property?.values,
      priorityFor(PropertyPool.Reserved, ReservedProperty.Introduction),
      preferenceFor(PropertyPool.Reserved, ReservedProperty.Introduction),
      property?.profileScopePriority,
      hiddenScopes,
    );

    return (value?.aliasAppliedBizValue ?? value?.bizValue) as string | undefined;
  }, [resource, priorityFor, hiddenScopes]);

  const handleOpenDrawer = () => {
    setEditValue(introduction || "");
    setIsDrawerOpen(true);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const serializedValue = editValue.trim()
        ? serializeStandardValue(editValue, StandardValueType.String)
        : undefined;

      await BApi.resource.putResourcePropertyValue(resource.id, {
        value: serializedValue,
        isBizValue: false,
        isCustomProperty: false,
        propertyId: ReservedProperty.Introduction,
      });
      setIsEditing(false);
      onReload?.();
    } finally {
      setIsSaving(false);
    }
  };

  const hasIntroduction = !!introduction;

  return (
    <>
      {hasIntroduction ? (
        <IntroductionBlock
          key={resource.id}
          autoExpand={autoExpand}
          gridHeight={gridHeight}
          onOpen={handleOpenDrawer}
        >
          <div dangerouslySetInnerHTML={{ __html: introduction }} className={contentClassName} />
        </IntroductionBlock>
      ) : (
        <button
          aria-label={t<string>("common.label.introduction")}
          className="bk-intro-empty flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-default-300/70 px-3 py-2 text-left text-xs text-default-400 transition-colors hover:border-primary/60 hover:bg-default-50/70 hover:text-default-700"
          type="button"
          onClick={handleOpenDrawer}
        >
          <span className="flex items-center gap-2">
            <FileTextOutlined aria-hidden />
            <span>{t("resource.tip.clickToAddIntroduction")}</span>
          </span>
          <span className="shrink-0 font-medium text-primary">+</span>
        </button>
      )}

      <Drawer
        isOpen={isDrawerOpen}
        placement="right"
        size="lg"
        onClose={() => {
          setIsDrawerOpen(false);
          setIsEditing(false);
        }}
      >
        <DrawerContent className="bk-root bk-workspace bk-dialog" data-bk-density="standard" data-bk-host="" data-bk-theme="app">
          <DrawerHeader>
            <div className="flex items-center gap-2">
              <FileTextOutlined />
              {t("common.label.introduction")}
            </div>
          </DrawerHeader>
          <DrawerBody className="pb-6">
            {isEditing ? (
              <div className="flex flex-col gap-4 h-full">
                <Textarea
                  aria-label={t<string>("common.label.introduction")}
                  className="flex-1"
                  minRows={10}
                  placeholder={t<string>("resource.placeholder.enterIntroduction")}
                  value={editValue}
                  onValueChange={setEditValue}
                />
                <div className="flex gap-2 justify-end">
                  <Button
                    size="sm"
                    intent="ghost"
                    onPress={() => {
                      setIsEditing(false);
                      setEditValue(introduction || "");
                    }}
                  >
                    {t("common.action.cancel")}
                  </Button>
                  <Button intent="primary" isLoading={isSaving} size="sm" onPress={handleSave}>
                    {t("common.action.save")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-4">
                {hasIntroduction ? (
                  <div
                    dangerouslySetInnerHTML={{ __html: introduction }}
                    className={`flex-1 text-sm leading-relaxed text-default-700 ${contentClassName}`}
                  />
                ) : (
                  <p className="flex-1 text-sm text-default-400">
                    {t<string>("resource.state.noIntroductionYet")}
                  </p>
                )}
                <div className="flex justify-end border-t border-default-200 pt-3">
                  <Button
                    intent="primary"
                    size="sm"
                    startContent={<EditOutlined />}
                    onPress={() => {
                      setEditValue(introduction || "");
                      setIsEditing(true);
                    }}
                  >
                    {t("common.action.edit")}
                  </Button>
                </div>
              </div>
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </>
  );
};

IntroductionSummary.displayName = "IntroductionSummary";

export default IntroductionSummary;
