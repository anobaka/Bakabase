"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DeleteOutlined } from "@ant-design/icons";

import BApi from "@/sdk/BApi";
import { Button, Card, CardBody, CardHeader, Divider } from "@/components/bakaui";
import { Chip, PageHeader } from "@/components/bakaui-next";
import { ResourceCacheType } from "@/sdk/constants";
import { usePageLoad } from "@/hooks/usePageLoad";

type MediaLibraryCacheOverview = {
  mediaLibraryId: number;
  mediaLibraryName: string;
  resourceCacheCountMap: Record<string, number>;
  resourceCount: number;
};

type UnassociatedCacheOverview = {
  resourceCacheCountMap: Record<string, number>;
  resourceCount: number;
};

type CacheOverview = {
  mediaLibraryCaches: MediaLibraryCacheOverview[];
  unassociatedCaches?: UnassociatedCacheOverview;
};
const CachePage = () => {
  const { t } = useTranslation();
  const [cacheOverview, setCacheOverview] = useState<CacheOverview>();

  const reload = async () => {
    const r = await BApi.cache.getCacheOverview();

    if (r.code) return false;
    setCacheOverview(
      r.data ?? {
        mediaLibraryCaches: [],
      },
    );
  };

  const initialLoad = usePageLoad(reload);

  if (initialLoad) return initialLoad;

  return (
    <div className="bk-page flex max-w-[1600px] flex-col gap-4">
      <PageHeader
        description={t<string>("cache.description")}
        icon="data"
        title={t<string>("menu.cache")}
      />
      <div className={"flex flex-col gap-2"}>
        {cacheOverview?.mediaLibraryCaches && cacheOverview.mediaLibraryCaches.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
            {cacheOverview.mediaLibraryCaches.map((item, idx) => {
              return (
                <Card key={idx} className="bk-page-surface" shadow="none">
                  <CardHeader className="bg-[var(--bk-raised)]">
                    <div>
                      <div className="break-words text-base font-semibold text-[var(--bk-ink)]">
                        {item.mediaLibraryName}
                      </div>
                      <div className="text-small text-default-500">
                        {t<string>("cache.label.resourceCount")}: {item.resourceCount}
                      </div>
                    </div>
                  </CardHeader>
                  <Divider />
                  <CardBody className="gap-2">
                    {Object.keys(item.resourceCacheCountMap).map((key, idx) => {
                      const type = parseInt(key, 10) as ResourceCacheType;

                      return (
                        <div key={idx} className="flex flex-wrap items-center gap-2 tabular-nums">
                          <Chip>
                            {t<string>("cache.label.cached")}{" "}
                            {t<string>(
                              `cache.resourceCacheType.${ResourceCacheType[type].toLowerCase()}`,
                            )}
                          </Chip>
                          {item.resourceCacheCountMap[type]}
                          <Button
                            isIconOnly
                            aria-label={t<string>("common.action.delete")}
                            className="ml-auto"
                            color={"danger"}
                            size={"sm"}
                            variant={"light"}
                            onClick={() => {
                              BApi.cache
                                .deleteResourceCacheByMediaLibraryIdAndCacheType(
                                  item.mediaLibraryId,
                                  parseInt(key, 10) as ResourceCacheType,
                                )
                                .then((r) => {
                                  if (!r.code) {
                                    reload();
                                  }
                                });
                            }}
                          >
                            <DeleteOutlined className={"text-base"} />
                          </Button>
                        </div>
                      );
                    })}
                  </CardBody>
                  {/* <Divider /> */}
                  {/* <CardFooter> */}
                  {/*   <Link isExternal showAnchorIcon href="https://github.com/nextui-org/nextui"> */}
                  {/*     Visit source code on GitHub. */}
                  {/*   </Link> */}
                  {/* </CardFooter> */}
                </Card>
              );
            })}
          </div>
        )}
        {cacheOverview?.unassociatedCaches &&
          cacheOverview.unassociatedCaches.resourceCount > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
              <Card className="bk-page-surface" shadow="none">
                <CardHeader className="bg-[var(--bk-raised)]">
                  <div>
                    <div className="break-words text-base font-semibold text-[var(--bk-ink)]">
                      {t<string>("cache.label.unassociatedResources")}
                    </div>
                    <div className="text-small text-default-500">
                      {t<string>("cache.label.resourceCount")}:{" "}
                      {cacheOverview.unassociatedCaches.resourceCount}
                    </div>
                  </div>
                </CardHeader>
                <Divider />
                <CardBody className="gap-2">
                  {Object.keys(cacheOverview.unassociatedCaches.resourceCacheCountMap).map(
                    (key, idx) => {
                      const type = parseInt(key, 10) as ResourceCacheType;

                      return (
                        <div key={idx} className="flex flex-wrap items-center gap-2 tabular-nums">
                          <Chip>
                            {t<string>("cache.label.cached")}{" "}
                            {t<string>(
                              `cache.resourceCacheType.${ResourceCacheType[type].toLowerCase()}`,
                            )}
                          </Chip>
                          {cacheOverview.unassociatedCaches!.resourceCacheCountMap[type]}
                          <Button
                            isIconOnly
                            aria-label={t<string>("common.action.delete")}
                            className="ml-auto"
                            color={"danger"}
                            size={"sm"}
                            variant={"light"}
                            onClick={() => {
                              BApi.cache
                                .deleteUnassociatedResourceCacheByCacheType(
                                  parseInt(key, 10) as ResourceCacheType,
                                )
                                .then((r) => {
                                  if (!r.code) {
                                    reload();
                                  }
                                });
                            }}
                          >
                            <DeleteOutlined className={"text-base"} />
                          </Button>
                        </div>
                      );
                    },
                  )}
                </CardBody>
              </Card>
            </div>
          )}
      </div>
    </div>
  );
};

CachePage.displayName = "CachePage";

export default CachePage;
