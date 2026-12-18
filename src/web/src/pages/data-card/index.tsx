"use client";

import type { IProperty } from "@/components/Property/models";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DeleteOutlined,
  EditOutlined,
  LayoutOutlined,
  PlusCircleOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import toast from "react-hot-toast";

import DataCardTypeEditor from "./components/DataCardTypeEditor";
import DataCardList from "./components/DataCardList";
import DisplayTemplateDesigner from "./components/DisplayTemplateDesigner";

import BApi from "@/sdk/BApi";
import {
  Button as LegacyButton,
  Card,
  CardBody,
  CardHeader,
  Divider,
  Modal,
  Tooltip,
} from "@/components/bakaui";
import { Button, PageHeader } from "@/components/bakaui-next";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { CustomPropertyAdditionalItem } from "@/sdk/constants";

interface DataCardType {
  id: number;
  name: string;
  propertyIds?: number[];
  identityPropertyIds?: number[];
  nameTemplate?: string;
  matchRules?: any;
  displayTemplate?: any;
  order: number;
  createdAt: string;
  updatedAt: string;
}

const DataCardPage = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [cardTypes, setCardTypes] = useState<DataCardType[]>([]);
  const [allProperties, setAllProperties] = useState<IProperty[]>([]);
  const [selectedTypeId, setSelectedTypeId] = useState<number | undefined>();

  const loadCardTypes = async () => {
    const rsp = await BApi.dataCardType.getAllDataCardTypes();
    const types = (rsp.data || []) as DataCardType[];

    setCardTypes(types);
    if (types.length > 0 && !selectedTypeId) {
      setSelectedTypeId(types[0].id);
    }
  };

  const loadProperties = async () => {
    // @ts-ignore
    const rsp = await BApi.customProperty.getAllCustomProperties({
      additionalItems: CustomPropertyAdditionalItem.None,
    });

    // @ts-ignore
    setAllProperties((rsp.data || []) as IProperty[]);
  };

  useEffect(() => {
    loadCardTypes();
    loadProperties();
  }, []);

  const handleDeleteType = (typeId: number) => {
    createPortal(Modal, {
      defaultVisible: true,
      title: t("common.action.delete"),
      children: t("dataCard.type.delete.confirm"),
      onOk: async () => {
        await BApi.dataCardType.deleteDataCardType(typeId);
        toast.success(t("common.success.deleted"));
        if (selectedTypeId === typeId) {
          setSelectedTypeId(undefined);
        }
        await loadCardTypes();
      },
    });
  };

  const selectedType = cardTypes.find((ct) => ct.id === selectedTypeId);

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-4 p-3 sm:p-5">
      <PageHeader icon="data" title={t<string>("dataCard.title")} />

      <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {/* Left: Card Type List */}
        <div className="min-w-0">
          <Card className="bk-page-surface min-w-0" shadow="none">
            <CardHeader className="flex items-center justify-between">
              <span className="font-semibold">{t("dataCard.type.title")}</span>
              <Button
                iconOnly
                aria-label={t<string>("dataCard.type.create")}
                intent="ghost"
                size="sm"
                onPress={() => {
                  createPortal(DataCardTypeEditor, {
                    allProperties,
                    onSaved: loadCardTypes,
                  });
                }}
              >
                <PlusCircleOutlined className="text-lg" />
              </Button>
            </CardHeader>
            <Divider />
            <CardBody className="p-0">
              {cardTypes.length === 0 ? (
                <div className="p-4 text-center text-default-400 text-sm">
                  {t("dataCard.card.noCards")}
                </div>
              ) : (
                <div className="flex flex-col">
                  {cardTypes.map((ct) => (
                    <div
                      key={ct.id}
                      aria-pressed={selectedTypeId === ct.id}
                      className={`flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-default-100 transition-colors ${
                        selectedTypeId === ct.id
                          ? "bg-[var(--bk-selected)] text-[var(--bk-accent)]"
                          : ""
                      }`}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedTypeId(ct.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedTypeId(ct.id);
                        }
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="text-sm truncate">{ct.name}</span>
                        {!ct.matchRules?.autoBindEnabled && (
                          <Tooltip
                            content={t<string>("dataCard.matchRules.autoBindDisabled.tooltip")}
                          >
                            <span
                              className="inline-flex items-center flex-shrink-0"
                              style={{ color: "hsl(var(--heroui-warning))" }}
                            >
                              <WarningOutlined className="text-base" />
                            </span>
                          </Tooltip>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          iconOnly
                          aria-label={t<string>("dataCard.type.edit")}
                          intent="ghost"
                          size="sm"
                          onPress={() => {
                            createPortal(DataCardTypeEditor, {
                              cardType: ct,
                              allProperties,
                              onSaved: loadCardTypes,
                            });
                          }}
                        >
                          <EditOutlined className="text-lg" />
                        </Button>
                        <Button
                          iconOnly
                          aria-label={t<string>("dataCard.type.displayTemplate")}
                          intent="ghost"
                          size="sm"
                          onPress={() => {
                            createPortal(DisplayTemplateDesigner, {
                              cardTypeId: ct.id,
                              propertyIds: ct.propertyIds || [],
                              allProperties,
                              displayTemplate: ct.displayTemplate,
                              onSaved: loadCardTypes,
                            });
                          }}
                        >
                          <LayoutOutlined className="text-lg" />
                        </Button>
                        <LegacyButton
                          isIconOnly
                          aria-label={t<string>("common.action.delete")}
                          color="danger"
                          size="sm"
                          variant="light"
                          onPress={() => handleDeleteType(ct.id)}
                        >
                          <DeleteOutlined className="text-lg" />
                        </LegacyButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Right: Card List for Selected Type */}
        <div className="min-w-0">
          {selectedType ? (
            <DataCardList allProperties={allProperties} cardType={selectedType} />
          ) : (
            <Card className="bk-page-surface min-w-0" shadow="none">
              <CardBody>
                <div className="text-center text-default-400 py-8">
                  {t("dataCard.card.noCards")}
                </div>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};

DataCardPage.displayName = "DataCardPage";

export default DataCardPage;
