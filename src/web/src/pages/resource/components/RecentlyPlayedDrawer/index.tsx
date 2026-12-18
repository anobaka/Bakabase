"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Drawer } from "@/components/bakaui-next";

import { Pagination, Spinner } from "@/components/bakaui";
import Resource from "@/components/Resource";
import {
  PropertyPool,
  ResourceProperty,
  ResourceSearchSortableProperty,
  SearchCombinator,
  SearchOperation,
} from "@/sdk/constants";
import { useResourceSearch } from "@/hooks/useResourceSearch";

interface IProps {
  isOpen: boolean;
  onClose: () => void;
}

const PAGE_SIZE = 100;

const RecentlyPlayedDrawer = ({ isOpen, onClose }: IProps) => {
  const { t } = useTranslation();
  const { resources, loading, response, search } = useResourceSearch();
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (isOpen) {
      search({
        pageSize: PAGE_SIZE,
        page,
        orders: [
          {
            property: ResourceSearchSortableProperty.PlayedAt,
            asc: false,
          },
        ],
        group: {
          combinator: SearchCombinator.And,
          filters: [
            {
              propertyPool: PropertyPool.Internal,
              propertyId: ResourceProperty.PlayedAt,
              operation: SearchOperation.IsNotNull,
              disabled: false,
            },
          ],
          disabled: false,
        },
      });
    }
  }, [isOpen, page]);

  const totalCount = response?.totalCount ?? 0;
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  return (
    <Drawer
      title={t("resource.recentlyPlayed.title")}
      description={
        totalCount > 0 ? t("resource.recentlyPlayed.count", { count: totalCount }) : undefined
      }
      isOpen={isOpen}
      size="xl"
      onClose={onClose}
    >
      {loading ? (
        <div className="flex justify-center items-center h-full">
          <Spinner size="lg" />
        </div>
      ) : resources.length === 0 ? (
        <div className="flex justify-center items-center h-full text-default-500">
          {t("resource.recentlyPlayed.empty")}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination page={page} size="sm" total={totalPages} onChange={(p) => setPage(p)} />
            </div>
          )}
          <div className="bk-recent-resources grid grid-cols-2 gap-3 sm:grid-cols-3">
            {resources.map((resource) => (
              <Resource key={resource.id} className="resource-grid-card" resource={resource} />
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination page={page} size="sm" total={totalPages} onChange={(p) => setPage(p)} />
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
};

RecentlyPlayedDrawer.displayName = "RecentlyPlayedDrawer";

export default RecentlyPlayedDrawer;
