"use client";

import { useTranslation } from "react-i18next";
import React, { useCallback, useState } from "react";
import { DeleteOutlined, EditOutlined } from "@ant-design/icons";
import toast from "react-hot-toast";

import {
  Chip as LegacyChip,
  Modal,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@/components/bakaui";
import { Button, Chip, Input, PageHeader, Textarea } from "@/components/bakaui-next";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import {
  DataSyncHeaderLink,
  DefinitionSyncRow,
  useDefinitionSync,
} from "@/features/data-sync/components/DefinitionsPageSync";
import {
  useOwnedCatalog,
  catalogItemKey,
  catalogItemApi,
  canEditCatalogItem,
  CatalogOwnerMark,
  CatalogSourceStatus,
  type OwnedCatalogItem,
} from "@/features/management/ownedCatalog";
import { extensionGroupName } from "@/components/ExtensionGroupSelect/displayName";
import BApi from "@/sdk/BApi";
import { usePageLoad } from "@/hooks/usePageLoad";

export type ExtensionGroup = {
  id: number;
  name: string;
  extensions?: string[];
};

// const testGroups: Group[] = [
const ExtensionGroupPage = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [groups, setGroups] = useState<ExtensionGroup[]>([]);
  const [editingGroup, setEditingGroup] = useState<OwnedCatalogItem<ExtensionGroup> | undefined>(
    undefined,
  );
  const catalog = useOwnedCatalog(groups, (api) => api.extensionGroup.getAllExtensionGroups());
  const allGroups = [...catalog.items].sort(
    (a, b) =>
      extensionGroupName(a.name, t).localeCompare(extensionGroupName(b.name, t)) ||
      catalogItemKey(a).localeCompare(catalogItemKey(b)),
  );
  const editingOwner =
    editingGroup?.owner && !editingGroup.owner.isLocal
      ? (catalog.sources.find(
          (source) =>
            source.serverId === editingGroup.owner!.serverId &&
            source.libraryEpoch === editingGroup.owner!.libraryEpoch,
        ) ?? { ...editingGroup.owner, available: false })
      : editingGroup?.owner;
  const canSave = canEditCatalogItem({ owner: editingOwner });
  const [editingExtensionsText, setEditingExtensionsText] = useState<string>("");

  const loadGroups = useCallback(async () => {
    const r = await BApi.extensionGroup.getAllExtensionGroups();

    if (r.code) return false;
    setGroups(r.data || []);
  }, []);

  const initialLoad = usePageLoad(loadGroups);
  const dataSync = useDefinitionSync("extensionGroup", loadGroups);

  if (initialLoad && !allGroups.length) return initialLoad;

  return (
    <div className="bk-page flex max-w-[1600px] flex-col gap-4">
      <Modal
        useNextActions
        footer={{ actions: ["ok", "cancel"], okProps: { isDisabled: !canSave } }}
        title={t<string>("extensionGroup.action.editGroup")}
        visible={!!editingGroup}
        onClose={() => setEditingGroup(undefined)}
        onOk={async () => {
          if (!editingGroup || !canSave) throw new Error(t("management.catalog.ownerUnavailable"));
          const api = catalogItemApi({ owner: editingOwner });
          const body = { name: editingGroup.name, extensions: editingGroup.extensions ?? [] };
          const r =
            editingGroup.id === 0
              ? await api.extensionGroup.addExtensionGroup(body)
              : await api.extensionGroup.putExtensionGroup(editingGroup.id, body);

          if (r.code) {
            toast.error(r.message!);
            throw new Error(r.message);
          }
          loadGroups();
          catalog.refresh();
          setEditingGroup(undefined);
        }}
      >
        <Input
          isRequired
          label={t<string>("common.label.name")}
          value={editingGroup && extensionGroupName(editingGroup.name, t)}
          onValueChange={(v) => {
            setEditingGroup({
              ...editingGroup!,
              name: v,
            });
          }}
        />
        <div>
          <Textarea
            label={t<string>("extensionGroup.label.extensions")}
            minRows={4}
            placeholder={t<string>("extensionGroup.input.separatePlaceholder")}
            value={editingExtensionsText}
            onValueChange={(v) => {
              setEditingExtensionsText(v);
              setEditingGroup({
                ...editingGroup!,
                extensions: extractExtensions(v)!,
              });
            }}
          />
          <div className={"mt-2 flex flex-wrap gap-1"}>
            {editingGroup?.extensions?.map((ext, i) => {
              return (
                <Chip key={i} tone="violet">
                  {ext}
                </Chip>
              );
            })}
          </div>
        </div>
      </Modal>
      {dataSync.host}
      <CatalogSourceStatus {...catalog} />
      <PageHeader
        actions={
          <>
            <Button
              intent="primary"
              size={"sm"}
              onPress={() => {
                setEditingExtensionsText("");
                setEditingGroup({
                  id: 0,
                  name: "",
                  extensions: [],
                });
              }}
            >
              {t<string>("extensionGroup.action.addGroup")}
            </Button>
            <DataSyncHeaderLink />
          </>
        }
        icon="data"
        title={t<string>("menu.extensionGroup")}
      />
      <Table
        isStriped
        removeWrapper
        aria-label={t<string>("menu.extensionGroup")}
        classNames={{
          base: "bk-page-surface min-w-0 overflow-x-auto",
          table: "max-sm:block sm:min-w-[530px]",
          thead: "max-sm:sr-only",
          tbody: "max-sm:block",
          tr: "max-sm:grid max-sm:grid-cols-1 max-sm:border-b max-sm:border-default-200 max-sm:py-2 max-sm:last:border-0",
          td: "max-sm:h-auto max-sm:py-1 max-sm:[overflow-wrap:anywhere]",
        }}
      >
        <TableHeader>
          <TableColumn>{t<string>("common.label.name")}</TableColumn>
          <TableColumn>{t<string>("extensionGroup.label.extensions")}</TableColumn>
          <TableColumn>{t<string>("common.label.operations")}</TableColumn>
        </TableHeader>
        <TableBody>
          {allGroups.map((eg) => {
            return (
              <TableRow key={catalogItemKey(eg)}>
                <TableCell>
                  <div className="flex min-w-24 flex-wrap items-center gap-2">
                    {extensionGroupName(eg.name, t)}
                    <CatalogOwnerMark owner={eg.owner} />
                    {(!eg.owner || eg.owner.isLocal) && (
                      <DefinitionSyncRow
                        kind="extensionGroup"
                        localKey={String(eg.id)}
                        menu={false}
                        name={extensionGroupName(eg.name, t)}
                        sync={dataSync}
                      />
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {eg.extensions?.map((ext, j) => {
                      return (
                        <LegacyChip
                          key={j}
                          isCloseable={canEditCatalogItem(eg)}
                          size={"sm"}
                          variant={"flat"}
                          onClose={async () => {
                            await catalogItemApi(eg).extensionGroup.putExtensionGroup(eg.id, {
                              name: eg.name,
                              extensions: eg.extensions?.filter((_, index) => index !== j) ?? [],
                            });
                            loadGroups();
                            catalog.refresh();
                          }}
                        >
                          {ext}
                        </LegacyChip>
                      );
                    })}
                  </div>
                </TableCell>
                <TableCell>
                  <div className={"flex items-center gap-1"}>
                    <Button
                      iconOnly
                      aria-label={t<string>("common.action.edit")}
                      intent="ghost"
                      isDisabled={!canEditCatalogItem(eg)}
                      size={"sm"}
                      onPress={() => {
                        setEditingExtensionsText((eg.extensions ?? []).join(" "));
                        setEditingGroup(JSON.parse(JSON.stringify(eg)));
                      }}
                    >
                      <EditOutlined className={"text-base"} />
                    </Button>
                    <Button
                      iconOnly
                      aria-label={t<string>("common.action.delete")}
                      className="!text-[var(--bk-danger)]"
                      intent="ghost"
                      isDisabled={!canEditCatalogItem(eg)}
                      size={"sm"}
                      onPress={() => {
                        createPortal(Modal, {
                          defaultVisible: true,
                          useNextActions: true,
                          okProps: { color: "danger", children: t("common.action.delete") },
                          title: t<string>("extensionGroup.confirm.deleteTitle"),
                          children: t<string>("common.confirm.irreversibleWarning"),
                          onOk: async () => {
                            await catalogItemApi(eg).extensionGroup.deleteExtensionGroup(eg.id);
                            loadGroups();
                            catalog.refresh();
                          },
                        });
                      }}
                    >
                      <DeleteOutlined className={"text-base"} />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
};

ExtensionGroupPage.displayName = "ExtensionGroupPage";
//   {
//     id: 1,
//     name: 'Group 1',
//     extensions: ['.jpg', '.png'],
//   },
//   {
//     id: 2,
//     name: 'Group 2',
//     extensions: ['.mp4', '.avi'],
//   },
//   {
//     id: 3,
//     name: 'Group 3',
//     extensions: ['.docx', '.pdf'],
//   },
//   {
//     id: 4,
//     name: 'Group 4',
//     extensions: ['.xlsx', '.csv'],
//   },
//   {
//     id: 5,
//     name: 'Group 5',
//     extensions: ['.pptx', '.txt'],
//   },
// ];

function extractExtensions(text: string): string[] {
  const extensions = text
    .replace(/\n/g, " ")
    .split(" ")
    .map((x) => x.trim().replace(/^\.+|\.+$/g, ""))
    .filter((x) => x.length > 0)
    .map((x) => `.${x}`);

  return Array.from(new Set(extensions));
}

export default ExtensionGroupPage;
