import type { Resource as ResourceModel } from "@/core/models/Resource";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { AiOutlineFolderAdd } from "react-icons/ai";

import { Button, Chip, Spinner } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import PreferenceBadge from "@/components/PreferenceBadge";
import ResourceCover from "@/components/Resource/components/ResourceCover";
import DetailModal from "@/components/Resource/components/DetailModal";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { catalogOwnerSearch } from "@/features/management/ownedCatalog";
import { serializeStandardValue } from "@/components/StandardValue/helpers";
import {
  PreferenceTier,
  PropertyPool,
  ResourceAdditionalItem,
  ResourceProperty,
  ResourceSearchSortableProperty,
  SearchCombinator,
  SearchOperation,
  StandardValueType,
} from "@/sdk/constants";
import { usePendingSearchStore } from "@/stores/pendingSearch";

interface SimilarEntry {
  resource: ResourceModel;
  relationHint: string;
  preferenceTier?: PreferenceTier | null;
}

export default function SimilarResourcesSection({
  resource,
  onNavigateResource,
}: {
  resource: ResourceModel;
  onNavigateResource?: () => void;
}) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const owner = useResourceOwner();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const setPendingSearch = usePendingSearchStore((s) => s.setPendingSearch);

  const [entries, setEntries] = useState<SimilarEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingCollection, setSavingCollection] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        const simRes = await api.preference.getSimilarResourcesForResource(resource.id, {
          count: 10,
        });
        if (!active || simRes.code || !simRes.data?.length) {
          if (active) setEntries([]);
          return;
        }
        const ids = simRes.data
          .map((x) => x.resourceId)
          .filter((x): x is number => typeof x === "number");
        if (!ids.length) {
          if (active) setEntries([]);
          return;
        }
        const resDetails = await api.resource.getResourcesByKeys({
          ids,
          additionalItems: ResourceAdditionalItem.Cover,
        });
        if (!active) return;
        const map = new Map<number, ResourceModel>();
        for (const r of (resDetails.data ?? []) as ResourceModel[]) {
          map.set(r.id, owner ? { ...r, owner } : r);
        }
        const merged: SimilarEntry[] = [];
        for (const s of simRes.data) {
          if (s.resourceId == null) continue;
          const full = map.get(s.resourceId);
          if (full) {
            merged.push({
              resource: full,
              relationHint: s.relationHint ?? "",
              preferenceTier: (s.preferenceTier as PreferenceTier | undefined) ?? full.preferenceTier,
            });
          }
        }
        setEntries(merged);
      } catch {
        if (active) setEntries([]);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [api, owner, resource.id]);

  if (loading) {
    return (
      <div className="mt-4 flex items-center gap-2 rounded-xl border border-default-200 p-3 text-xs text-default-500">
        <Spinner size="sm" />
        <span>{t<string>("preference.similar.title")}</span>
      </div>
    );
  }

  if (entries.length === 0) return null;

  const saveAsCollection = async () => {
    setSavingCollection(true);
    try {
      const baseName = resource.displayName || resource.fileName || `#${resource.id}`;
      const name = t<string>("preference.similar.collectionDefaultName", {
        name: baseName.slice(0, 28),
      });
      const created = await api.collection.addCollection({ name });
      const colId = created.data?.id;
      if (colId != null) {
        const memberIds = [resource.id, ...entries.map((e) => e.resource.id)];
        await api.collection.addCollectionMembers(colId, { resourceIds: memberIds });
        toast.success(t<string>("preference.toast.collectionSaved", { name }));
      }
    } finally {
      setSavingCollection(false);
    }
  };

  const expandInResources = () => {
    setPendingSearch({
      page: 1,
      pageSize: 100,
      orders: [{ property: ResourceSearchSortableProperty.PreferenceScore, asc: false }],
      group: {
        combinator: SearchCombinator.And,
        disabled: false,
        filters: [
          {
            propertyPool: PropertyPool.Internal,
            propertyId: ResourceProperty.PreferenceTier,
            operation: SearchOperation.In,
            dbValue: serializeStandardValue(
              [
                String(PreferenceTier.StronglyRecommended),
                String(PreferenceTier.Recommended),
              ],
              StandardValueType.ListString,
            ),
            disabled: false,
          },
        ],
      },
      ...catalogOwnerSearch(owner),
    });
    onNavigateResource?.();
    navigate("/resource");
  };

  return (
    <section
      aria-label={t<string>("preference.similar.title")}
      className="mt-5 flex flex-col gap-3 rounded-xl border border-default-200 bg-content1 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{t<string>("preference.similar.title")}</h3>
          <p className="text-xs text-default-500">
            {t<string>("preference.similar.subtitle", { count: entries.length })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            color="primary"
            isLoading={savingCollection}
            size="sm"
            startContent={<AiOutlineFolderAdd />}
            variant="flat"
            onPress={saveAsCollection}
          >
            {t<string>("preference.action.saveAsCollection")}
          </Button>
          <Button size="sm" variant="light" onPress={expandInResources}>
            {t<string>("preference.action.expandInResources")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
        {entries.map((entry) => {
          const r = entry.resource;
          const title = r.displayName || r.fileName || `#${r.id}`;
          const openSimilarDetail = () =>
            createPortal(DetailModal, {
              id: r.id,
              initialResource: r,
            });

          return (
            <div
              key={r.id}
              className="flex cursor-pointer flex-col overflow-hidden rounded-lg border border-default-200 bg-content2/50 transition-colors hover:border-primary"
              role="button"
              tabIndex={0}
              onClick={openSimilarDetail}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openSimilarDetail();
                }
              }}
            >
              <div className="relative h-28 w-full overflow-hidden bg-default-100">
                <ResourceCover
                  disableCarousel
                  disableMediaPreviewer
                  resource={r}
                  showBiggerOnHover={false}
                />
                <div className="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
                  <PreferenceBadge mode="tier" tier={entry.preferenceTier} />
                  {entry.relationHint && (
                    <Chip radius="sm" size="sm" variant="solid">
                      {entry.relationHint}
                    </Chip>
                  )}
                </div>
              </div>
              <div className="p-2">
                <div className="line-clamp-2 text-xs font-medium" title={title}>
                  {title}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
