import { Button, Radio, RadioGroup, Spinner } from "@heroui/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import Configurations from "../../Configurations";

import { ThirdPartyId } from "@/sdk/constants";
import BApi from "@/sdk/BApi";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";

type Favorites = { id: number; title: string; mediaCount?: number };

type Props = {
  site: ThirdPartyId;
  isDisabled?: boolean;
  value?: number;
  onChange?: (value: number) => void;
};

const FavoritesSelector = ({ site, isDisabled, value, onChange }: Props) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [loadingFavorites, setLoadingFavorites] = useState(false);
  const [favorites, setFavorites] = useState<Favorites[]>([]);

  useEffect(() => {
    loadFavorites();
  }, [site]);

  const loadFavorites = async () => {
    setLoadingFavorites(true);
    try {
      const slug = ThirdPartyId[site]?.toLowerCase();

      if (!slug) return;
      const r = await BApi.request<{ code: number; data?: Favorites[] }>({
        path: `/${encodeURIComponent(slug)}/favorites`,
        method: "GET",
        format: "json",
      });

      if (!r.code) {
        setFavorites(r.data || []);
      }
    } finally {
      setLoadingFavorites(false);
    }
  };

  const renderFavorites = () => {
    if (loadingFavorites) {
      return <Spinner size="sm" />;
    }

    if (favorites.length === 0) {
      return (
        <div className={"flex items-center gap-2"}>
          {t<string>("downloader.favorites.noFavorites")}
          <Button
            color={"primary"}
            size={"sm"}
            variant={"light"}
            onPress={() => {
              createPortal(Configurations, {
                onSubmitted: async () => {
                  await loadFavorites();
                },
              });
            }}
          >
            {t<string>("downloader.favorites.setupNow")}
          </Button>
        </div>
      );
    }

    return (
      <RadioGroup
        isDisabled={isDisabled}
        label={t<string>("downloader.favorites.selectFavorites")}
        orientation="horizontal"
        size={"sm"}
        value={value?.toString()}
        onValueChange={(value) => {
          onChange?.(parseInt(value, 10));
        }}
      >
        {favorites.map((f) => {
          return (
            <Radio key={f.id} value={f.id.toString()}>
              {f.title}
              {f.mediaCount ? `(${f.mediaCount})` : ""}
            </Radio>
          );
        })}
      </RadioGroup>
    );
  };

  return <div className="flex items-center gap-2">{renderFavorites()}</div>;
};

export default FavoritesSelector;
