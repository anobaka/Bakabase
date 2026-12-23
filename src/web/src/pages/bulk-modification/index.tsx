"use client";

import type { BulkModification as BulkModificationModel } from "@/pages/bulk-modification/components/BulkModification";

import { useTranslation } from "react-i18next";
import { DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { useUpdate } from "react-use";
import toast from "react-hot-toast";
import { AiOutlineInbox } from "react-icons/ai";

import BulkModification from "./components/BulkModification";

import {
  Accordion,
  AccordionItem,
  Button as LegacyButton,
  Chip as LegacyChip,
  Modal,
  Spinner,
  Tooltip,
} from "@/components/bakaui";
import { Button, Chip, Input, PageHeader } from "@/components/bakaui-next";
import BApi from "@/sdk/BApi";
import { HelpCenterButton } from "@/components/HelpCenter";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";

const BulkModification2Page = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const forceUpdate = useUpdate();

  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [bulkModifications, setBulkModifications] = useState<BulkModificationModel[]>();
  const isFirstLoad = useRef(true);

  const loadAllBulkModifications = useCallback(async (expandNewest = false) => {
    const r = await BApi.bulkModification.getAllBulkModifications();
    const bms = r.data || [];

    setBulkModifications(bms);
    if (isFirstLoad.current) {
      setExpandedKeys(bms.length > 0 ? [bms[0]!.id.toString()] : []);
      isFirstLoad.current = false;
    } else if (expandNewest && bms.length > 0) {
      const newest = [...bms].sort((a, b) => b.id - a.id)[0]!;
      const newestKey = newest.id.toString();

      setExpandedKeys((prev) => (prev.includes(newestKey) ? prev : [...prev, newestKey]));
    }
  }, []);

  useEffect(() => {
    void loadAllBulkModifications();
  }, []);

  const handleAdd = () => {
    BApi.bulkModification.addBulkModification().then(() => {
      void loadAllBulkModifications(true);
    });
  };

  const renderEmptyState = () => (
    <div className="bk-page-surface flex flex-col items-center justify-center min-h-[400px] gap-4 p-5">
      <AiOutlineInbox className="text-6xl text-default-300" />
      <div className="text-default-500 text-center">
        <p className="text-lg mb-2">{t<string>("bulkModification.empty.noData")}</p>
        <p className="text-sm text-default-400">{t<string>("helpCenter.bulkModification.intro")}</p>
      </div>
      <Button intent="primary" startContent={<PlusOutlined />} onPress={handleAdd}>
        {t<string>("bulkModification.action.add")}
      </Button>
    </div>
  );

  const renderAccordionTitle = (bm: BulkModificationModel, isExpanded: boolean) => (
    <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2">
      {/* Left section: Name & Stats */}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <span className="font-medium">{bm.name}</span>
          {isExpanded && (
            <Button
              iconOnly
              aria-label={t<string>("bulkModification.action.editName")}
              intent="ghost"
              size="sm"
              onPress={() => {
                let newName = bm.name;

                createPortal(Modal, {
                  defaultVisible: true,
                  useNextActions: true,
                  size: "lg",
                  title: t<string>("bulkModification.action.editName"),
                  children: (
                    <Input
                      isRequired
                      aria-label={t<string>("bulkModification.action.editName")}
                      defaultValue={bm.name}
                      onValueChange={(v) => (newName = v.trim())}
                    />
                  ),
                  onOk: async () => {
                    if (newName.length === 0) {
                      toast.error(t<string>("bulkModification.error.nameEmpty"));
                      throw new Error("Name cannot be empty");
                    }
                    BApi.bulkModification
                      .patchBulkModification(bm.id, { name: newName })
                      .then((r) => {
                        if (!r.code) {
                          bm.name = newName;
                          forceUpdate();
                        }
                      });
                  },
                });
              }}
            >
              <EditOutlined className="text-base" />
            </Button>
          )}
        </div>
        <Chip>
          {t<string>("bulkModification.label.resourceCount", {
            count: bm.filteredResourceIds?.length || 0,
          })}
        </Chip>
        {bm.resourceDiffCount > 0 && (
          <LegacyChip color="warning" size="sm" variant="flat">
            {bm.resourceDiffCount} {t<string>("bulkModification.label.diffs")}
          </LegacyChip>
        )}
      </div>

      {/* Right section: Actions */}
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <LegacyChip className="text-default-400" size="sm" variant="light">
          {bm.createdAt}
        </LegacyChip>
        <Tooltip
          content={t<string>(
            bm.isActive
              ? "bulkModification.action.clickToDisable"
              : "bulkModification.action.clickToEnable",
          )}
        >
          <LegacyChip
            className="cursor-pointer"
            color={bm.isActive ? "success" : "default"}
            size="sm"
            variant={bm.isActive ? "flat" : "bordered"}
            onClick={(e) => {
              e.stopPropagation();
              BApi.bulkModification
                .patchBulkModification(bm.id, { isActive: !bm.isActive })
                .then(() => loadAllBulkModifications());
            }}
          >
            {t<string>(
              bm.isActive ? "bulkModification.status.enabled" : "bulkModification.status.disabled",
            )}
          </LegacyChip>
        </Tooltip>
        <Button
          intent="ghost"
          size="sm"
          onPress={() => {
            BApi.bulkModification.duplicateBulkModification(bm.id).then(() => {
              loadAllBulkModifications();
            });
          }}
        >
          {t<string>("bulkModification.action.duplicate")}
        </Button>
        <LegacyButton
          isIconOnly
          aria-label={t<string>("bulkModification.action.delete")}
          color="danger"
          size="sm"
          variant="light"
          onPress={() => {
            createPortal(Modal, {
              defaultVisible: true,
              useNextActions: true,
              okProps: { color: "danger", children: t("common.action.delete") },
              title: t<string>("bulkModification.action.delete"),
              children: t<string>("bulkModification.confirm.delete"),
              onOk: async () => {
                await BApi.bulkModification.deleteBulkModification(bm.id);
                loadAllBulkModifications();
              },
            });
          }}
        >
          <DeleteOutlined className="text-base" />
        </LegacyButton>
      </div>
    </div>
  );

  return (
    <div className="bk-page flex max-w-[1600px] flex-col gap-4">
      <PageHeader
        actions={
          <>
            <Button intent="primary" size="sm" startContent={<PlusOutlined />} onPress={handleAdd}>
              {t<string>("bulkModification.action.add")}
            </Button>
            {bulkModifications && bulkModifications.length > 0 && (
              <span className="text-sm text-default-400">
                {t<string>("bulkModification.label.count")}: {bulkModifications.length}
              </span>
            )}
            <HelpCenterButton
              label={t<string>("helpCenter.entry.howBulkModificationWorks")}
              topic="bulkModification"
            />
          </>
        }
        icon="data"
        title={t<string>("menu.bulkModification")}
      />

      {/* Content */}
      {bulkModifications ? (
        bulkModifications.length === 0 ? (
          renderEmptyState()
        ) : (
          <Accordion
            className="p-0"
            selectedKeys={expandedKeys}
            selectionMode="multiple"
            variant="splitted"
            onSelectionChange={(keys) => {
              if (!keys) {
                setExpandedKeys([]);
              }
              setExpandedKeys(Array.from(keys).map((x) => x as string));
            }}
          >
            {bulkModifications.map((bm) => {
              const isExpanded = expandedKeys.includes(bm.id.toString());

              return (
                <AccordionItem key={bm.id.toString()} title={renderAccordionTitle(bm, isExpanded)}>
                  <BulkModification
                    bm={bm}
                    onChange={(newBm) =>
                      setBulkModifications(
                        bulkModifications.map((b) => (b.id === newBm.id ? newBm : b)),
                      )
                    }
                  />
                </AccordionItem>
              );
            })}
          </Accordion>
        )
      ) : (
        <div className="flex items-center justify-center min-h-[400px]">
          <Spinner size="lg" />
        </div>
      )}
    </div>
  );
};

BulkModification2Page.displayName = "BulkModification2Page";

export default BulkModification2Page;
