"use client";

import type { CollectionModel } from "@/stores/collections";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { PlusOutlined, CloseOutlined } from "@ant-design/icons";
import { HiOutlineCollection } from "react-icons/hi";
import { useNavigate } from "react-router-dom";

import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import {
  Button,
  Chip,
  Listbox,
  ListboxItem,
  Popover,
  Spinner,
  Tooltip,
  toast,
} from "@/components/bakaui";
import {
  InternalProperty,
  PropertyPool,
  ResourceAdditionalItem,
  SearchCombinator,
  SearchOperation,
} from "@/sdk/constants";
import { usePendingSearchStore } from "@/stores/pendingSearch";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";

interface Props {
  resourceId: number;
  onChange?: () => void;
  /** Chips only, no label — for the detail modal's block layout. */
  compact?: boolean;
}

/**
 * Which collections this belongs to, and a way in or out of one.
 *
 * A rule member is shown but cannot be removed here: it is in the collection because it matches,
 * and taking it out would mean editing the rule, which is not something to do by accident from a
 * chip's ✕.
 */
const CollectionMemberships: React.FC<Props> = ({ resourceId, onChange, compact = false }) => {
  const BApi = useResourceApi();
  const owner = useResourceOwner();
  const { closeAllModals } = useBakabaseContext();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [all, setAll] = useState<CollectionModel[]>([]);
  const [memberOf, setMemberOf] = useState<number[]>([]);
  const [writtenDown, setWrittenDown] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [collectionsRsp, mappingsRsp] = await Promise.all([
        BApi.collection.getAllCollections({ withProgress: false }),
        BApi.resource.getCollectionIdsByResourceIds({ resourceIds: [resourceId] }),
      ]);

      setAll((collectionsRsp.data ?? []) as CollectionModel[]);
      // The mapping endpoint answers with written-down memberships only, which is exactly the
      // set that can be removed from here.
      setWrittenDown(new Set(mappingsRsp.data?.[resourceId] ?? []));

      const resourceRsp = await BApi.resource.getResourcesByKeys({
        ids: [resourceId],
        additionalItems: ResourceAdditionalItem.CollectionName,
      });

      setMemberOf(((resourceRsp.data?.[0] as any)?.collections ?? []).map((c: any) => c.id));
    } finally {
      setLoading(false);
    }
  }, [resourceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async (collectionId: number) => {
    await BApi.collection.addCollectionMembers(collectionId, { resourceIds: [resourceId] });
    toast.success(t<string>("resource.collections.added"));
    setAdding(false);
    await load();
    onChange?.();
  };

  const remove = async (collectionId: number) => {
    await BApi.collection.removeCollectionMembers(collectionId, { resourceIds: [resourceId] });
    toast.success(t<string>("resource.collections.removed"));
    await load();
    onChange?.();
  };

  const available = all.filter((c) => !memberOf.includes(c.id));

  if (loading) {
    return compact ? (
      <div className="bk-detail-association flex flex-col gap-2 rounded-xl border border-default-200/60 bg-default-50/50 p-3">
        <div className="bk-association-label flex items-center gap-1.5 text-xs font-medium text-default-500">
          <HiOutlineCollection className="text-sm" />
          <span>{t<string>("resource.collections.label")}</span>
        </div>
        <Spinner size="sm" />
      </div>
    ) : (
      <div className="flex items-center gap-2">
        <HiOutlineCollection className="text-base text-default-500" />
        <Spinner size="sm" />
      </div>
    );
  }

  // Hide empty collection card when there are no collections configured at all.
  if (compact && memberOf.length === 0 && available.length === 0) return null;

  const chips = (
    <div className="flex flex-wrap items-center gap-1.5 flex-1">
      {memberOf.length === 0 ? (
        <span className="text-xs text-default-400">{t<string>("common.label.none")}</span>
      ) : (
        memberOf.map((id) => {
          const collection = all.find((c) => c.id === id);
          const removable = writtenDown.has(id);

          return (
            <Chip
              key={id}
              className="bk-association-chip group/colchip"
              classNames={{ content: "bk-association-content" }}
              endContent={
                removable ? (
                  <Tooltip content={t<string>("resource.collections.remove")}>
                    <button
                      aria-label={t<string>("resource.collections.remove")}
                      className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full opacity-45 transition-all hover:bg-danger/20 hover:text-danger hover:opacity-100 group-hover/colchip:opacity-90 focus-visible:opacity-100"
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        remove(id);
                      }}
                    >
                      <CloseOutlined className="text-[10px]" />
                    </button>
                  </Tooltip>
                ) : (
                  <Tooltip content={t<string>("resource.collections.fromRule")}>
                    <span className="text-[10px] px-1 opacity-60">
                      {t<string>("resource.collections.ruleShort")}
                    </span>
                  </Tooltip>
                )
              }
              size="sm"
              style={{
                backgroundColor: collection?.color ? `${collection.color}20` : undefined,
                color: collection?.color ?? undefined,
              }}
              variant="flat"
              onClick={() => {
                if (!owner || owner.isLocal) {
                  navigate(`/collections/detail?id=${id}`);

                  return;
                }
                usePendingSearchStore.getState().setPendingSearch({
                  owner,
                  deviceIds: [owner.serverId],
                  page: 1,
                  pageSize: 50,
                  group: {
                    combinator: SearchCombinator.And,
                    disabled: false,
                    filters: [
                      {
                        propertyPool: PropertyPool.Internal,
                        propertyId: InternalProperty.CollectionMulti,
                        operation: SearchOperation.In,
                        dbValue: JSON.stringify([String(id)]),
                        disabled: false,
                      },
                    ],
                  },
                });
                closeAllModals();
                navigate("/resource");
              }}
            >
              <span className="cursor-pointer">
                {collection?.name ?? t<string>("common.state.unknown")}
              </span>
            </Chip>
          );
        })
      )}
      <Popover
        placement="bottom-end"
        trigger={
          <Button
            isIconOnly
            aria-label={t<string>("resource.collections.pick")}
            className="bk-association-add min-w-6 w-6 h-6 rounded-full border border-dashed border-default-300/80 text-default-500 hover:border-primary hover:text-primary"
            isDisabled={available.length === 0}
            size="sm"
            variant="light"
          >
            <PlusOutlined className="text-xs" />
          </Button>
        }
        visible={adding}
        onOpenChange={setAdding}
      >
        <div className="max-h-60 overflow-y-auto min-w-[200px]">
          <Listbox
            aria-label={t<string>("resource.collections.pick")}
            onAction={(key) => add(parseInt(key as string, 10))}
          >
            {available.map((c) => (
              <ListboxItem key={c.id} textValue={c.name}>
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: c.color || "#888" }}
                  />
                  <span>{c.name}</span>
                </div>
              </ListboxItem>
            ))}
          </Listbox>
        </div>
      </Popover>
    </div>
  );

  if (compact) {
    return (
      <div className="bk-detail-association flex flex-col gap-2 rounded-xl border border-default-200/60 bg-default-50/50 p-3">
        <div className="bk-association-label flex items-center gap-1.5 text-xs font-medium text-default-500">
          <HiOutlineCollection className="text-sm" />
          <span>{t<string>("resource.collections.label")}</span>
        </div>
        {chips}
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2">
      <div className="flex items-center gap-1 text-sm text-default-500 shrink-0 pt-0.5">
        <HiOutlineCollection className="text-base" />
        <span>{t<string>("resource.collections.label")}</span>
      </div>
      {chips}
    </div>
  );
};

CollectionMemberships.displayName = "CollectionMemberships";

export default CollectionMemberships;
