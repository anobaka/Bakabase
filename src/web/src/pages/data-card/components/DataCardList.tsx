"use client";

import type { IProperty } from "@/components/Property/models";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DatabaseOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusCircleOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import toast from "react-hot-toast";

import DataCardEditor from "./DataCardEditor";
import CreateInitialDataModal from "./CreateInitialDataModal";

import BApi from "@/sdk/BApi";
import {
  Card,
  CardBody,
  CardHeader,
  Divider,
  Modal,
  Pagination,
  Tooltip,
} from "@/components/bakaui";
import { Button, Chip, Input } from "@/components/bakaui-next";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import DataCardBody from "@/components/DataCardBody";
import { useSearchByDataCard } from "@/hooks/useSearchByDataCard";

interface DataCardType {
  id: number;
  name: string;
  propertyIds?: number[];
  identityPropertyIds?: number[];
  nameTemplate?: string;
  matchRules?: any;
  displayTemplate?: any;
}

interface DataCardItem {
  id: number;
  typeId: number;
  name?: string;
  propertyValues?: {
    id: number;
    cardId: number;
    propertyId: number;
    value?: string;
    scope: number;
  }[];
  createdAt: string;
  updatedAt: string;
}

interface DataCardListProps {
  cardType: DataCardType;
  allProperties: IProperty[];
}

const DataCardList = ({ cardType, allProperties }: DataCardListProps) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const { canSearch, triggerSearch } = useSearchByDataCard();
  const [cards, setCards] = useState<DataCardItem[]>([]);
  const [keyword, setKeyword] = useState("");
  const [pageIndex, setPageIndex] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const pageSize = 20;

  const typeProperties = allProperties.filter(
    (p) => cardType.propertyIds?.includes(p.id!) ?? false,
  );

  const loadCards = async (page?: number, kw?: string) => {
    const rsp = await BApi.dataCard.searchDataCards({
      typeId: cardType.id,
      keyword: (kw ?? keyword) || undefined,
      pageIndex: page ?? pageIndex,
      pageSize,
    });

    setCards((rsp.data || []) as DataCardItem[]);
    setTotalCount((rsp as any).totalCount || 0);
  };

  const handleSearch = () => {
    setPageIndex(1);
    loadCards(1);
  };

  useEffect(() => {
    setKeyword("");
    setPageIndex(1);
    loadCards(1, "");
  }, [cardType.id]);

  const handleDelete = (cardId: number) => {
    createPortal(Modal, {
      defaultVisible: true,
      useNextActions: true,
      okProps: { color: "danger", children: t("common.action.delete") },
      title: t("common.action.delete"),
      children: t("dataCard.card.delete.confirm"),
      onOk: async () => {
        await BApi.dataCard.deleteDataCard(cardId);
        toast.success(t("common.success.deleted"));
        await loadCards();
      },
    });
  };

  const totalPages = Math.ceil(totalCount / pageSize);

  return (
    <Card className="bk-page-surface min-w-0" shadow="none">
      <CardHeader className="bk-page-header px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 break-words font-semibold">
            {cardType.name} - {t("dataCard.card.title")}
          </span>
          <Chip tone="violet">{totalCount}</Chip>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Input
            aria-label={t("dataCard.card.search.placeholder")}
            className="flex-1 basis-48 sm:max-w-64"
            endContent={
              <Button
                iconOnly
                aria-label={t<string>("common.action.search")}
                intent="ghost"
                size="sm"
                onPress={handleSearch}
              >
                <SearchOutlined className="text-small" />
              </Button>
            }
            placeholder={t("dataCard.card.search.placeholder")}
            value={keyword}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                handleSearch();
              }
            }}
            onValueChange={setKeyword}
          />
          <Button
            className="whitespace-nowrap"
            intent="primary"
            size="sm"
            onPress={() => {
              createPortal(DataCardEditor, {
                cardType,
                allProperties: typeProperties,
                onSaved: () => loadCards(),
              });
            }}
          >
            <PlusCircleOutlined aria-hidden className="text-lg" />
            {t("dataCard.card.create")}
          </Button>
          <Button
            className="whitespace-nowrap"
            size="sm"
            onPress={() => {
              createPortal(CreateInitialDataModal, {
                typeId: cardType.id,
                typeName: cardType.name,
                onCreated: () => loadCards(),
              });
            }}
          >
            <DatabaseOutlined aria-hidden className="text-lg" />
            {t("dataCard.action.createInitialData")}
          </Button>
          <Button
            className="!text-[var(--bk-danger)]"
            intent="ghost"
            isDisabled={totalCount === 0}
            size="sm"
            onPress={() => {
              createPortal(Modal, {
                defaultVisible: true,
                useNextActions: true,
                okProps: { color: "danger", children: t("common.action.delete") },
                title: t("dataCard.action.deleteAll"),
                children: t("dataCard.action.deleteAll.confirm"),
                onOk: async () => {
                  // @ts-ignore - SDK will update after server restart
                  await BApi.dataCard.deleteDataCardsByType(cardType.id);
                  toast.success(t("common.success.deleted"));
                  await loadCards();
                },
              });
            }}
          >
            <DeleteOutlined aria-hidden className="text-lg" />
            {t("dataCard.action.deleteAll")}
          </Button>
        </div>
      </CardHeader>
      <Divider />
      <CardBody>
        {cards.length === 0 ? (
          <div className="text-center text-[var(--bk-muted)] py-8">
            {t("dataCard.card.noCards")}
          </div>
        ) : (
          <>
            <div
              className="grid gap-3"
              style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}
            >
              {cards.map((card) => {
                const searchEnabled = canSearch(card, cardType, allProperties);

                return (
                  <Card key={card.id} className="bk-page-surface min-w-0" shadow="none">
                    <CardBody className="p-3">
                      <div className="mb-2 flex min-w-0 items-center justify-between gap-2 border-b border-[var(--bk-line)] pb-2">
                        <span
                          className="min-w-0 truncate text-sm font-semibold text-[var(--bk-ink)]"
                          title={card.name}
                        >
                          {card.name || "-"}
                        </span>
                        <div className="flex gap-1 flex-shrink-0">
                          <Tooltip
                            content={
                              searchEnabled
                                ? t<string>("dataCard.search.button.tooltip")
                                : t<string>("dataCard.search.disabled.tooltip")
                            }
                          >
                            <span>
                              <Button
                                iconOnly
                                aria-label={t<string>("dataCard.search.button.tooltip")}
                                intent="ghost"
                                isDisabled={!searchEnabled}
                                size="sm"
                                onPress={() => triggerSearch(card, cardType, allProperties)}
                              >
                                <SearchOutlined className="text-lg" />
                              </Button>
                            </span>
                          </Tooltip>
                          <Button
                            iconOnly
                            aria-label={t<string>("dataCard.card.edit")}
                            intent="ghost"
                            size="sm"
                            onPress={() => {
                              createPortal(DataCardEditor, {
                                card,
                                cardType,
                                allProperties: typeProperties,
                                onSaved: () => loadCards(),
                              });
                            }}
                          >
                            <EditOutlined className="text-lg" />
                          </Button>
                          <Button
                            iconOnly
                            aria-label={t<string>("common.action.delete")}
                            className="!text-[var(--bk-danger)]"
                            intent="ghost"
                            size="sm"
                            onPress={() => handleDelete(card.id)}
                          >
                            <DeleteOutlined aria-hidden className="text-lg" />
                          </Button>
                        </div>
                      </div>
                      <DataCardBody allProperties={allProperties} card={card} cardType={cardType} />
                    </CardBody>
                  </Card>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="mt-4 flex overflow-x-auto sm:justify-center">
                <Pagination
                  page={pageIndex}
                  total={totalPages}
                  onChange={(page) => {
                    setPageIndex(page);
                    loadCards(page);
                  }}
                />
              </div>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
};

export default DataCardList;
