"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  Input,
  Accordion,
  AccordionItem,
  Textarea,
} from "@heroui/react";
import { AiOutlineQuestionCircle, AiOutlineCheck, AiOutlineClose } from "react-icons/ai";

import { toast } from "@/components/bakaui";
import Tooltip from "@/components/bakaui/components/Tooltip";
import { CookieValidatorTarget, ThirdPartyId } from "@/sdk/constants";
import SourceDefaultDownloadPathField from "@/components/ThirdPartyConfig/base/SourceDefaultDownloadPathField";
import {
  useBilibiliOptionsStore,
  useExHentaiOptionsStore,
  usePixivOptionsStore,
  useSoulPlusOptionsStore,
  useBangumiOptionsStore,
  useCienOptionsStore,
  useDLsiteOptionsStore,
  useFanboxOptionsStore,
  useFantiaOptionsStore,
  usePatreonOptionsStore,
  useTmdbOptionsStore,
  useSteamOptionsStore,
} from "@/stores/options";
import BApi from "@/sdk/BApi";
import BetaChip from "@/components/Chips/BetaChip";
import {
  ExHentaiConfig,
  SteamConfig,
  DLsiteConfig,
  DownloaderOptionsConfig,
  SimpleThirdPartyConfig,
} from "@/components/ThirdPartyConfig";
import { notifyCookieCaptureDismissal } from "@/components/ThirdPartyConfig/notifyCookieCaptureDismissal";
import { useCookieCaptureAvailable } from "@/stores/remoteAccess";

const downloaderThirdPartyIds: Record<string, ThirdPartyId> = {
  bilibili: ThirdPartyId.Bilibili,
  pixiv: ThirdPartyId.Pixiv,
  cien: ThirdPartyId.Cien,
  fanbox: ThirdPartyId.Fanbox,
  fantia: ThirdPartyId.Fantia,
  patreon: ThirdPartyId.Patreon,
};

const ThirdParty = ({
  applyPatches = () => {},
}: {
  applyPatches: (API: any, patches: any) => void;
}) => {
  const { t } = useTranslation();

  const bilibiliOptions = useBilibiliOptionsStore((state) => state.data);
  const exhentaiOptions = useExHentaiOptionsStore((state) => state.data);
  const pixivOptions = usePixivOptionsStore((state) => state.data);
  const soulPlusOptions = useSoulPlusOptionsStore((state) => state.data);
  const bangumiOptions = useBangumiOptionsStore((state) => state.data);
  const cienOptions = useCienOptionsStore((state) => state.data);
  const dlsiteOptions = useDLsiteOptionsStore((state) => state.data);
  const fanboxOptions = useFanboxOptionsStore((state) => state.data);
  const fantiaOptions = useFantiaOptionsStore((state) => state.data);
  const patreonOptions = usePatreonOptionsStore((state) => state.data);
  const tmdbOptions = useTmdbOptionsStore((state) => state.data);
  const steamOptions = useSteamOptionsStore((state) => state.data);

  const [tmpBilibiliOptions, setTmpBilibiliOptions] = useState(bilibiliOptions || {});
  const [tmpPixivOptions, setTmpPixivOptions] = useState(pixivOptions || {});
  const [tmpSoulPlusOptions, setTmpSoulPlusOptions] = useState(soulPlusOptions || {});
  const [tmpBangumiOptions, setTmpBangumiOptions] = useState(bangumiOptions || {});
  const [tmpCienOptions, setTmpCienOptions] = useState(cienOptions || {});
  const [tmpFanboxOptions, setTmpFanboxOptions] = useState(fanboxOptions || {});
  const [tmpFantiaOptions, setTmpFantiaOptions] = useState(fantiaOptions || {});
  const [tmpPatreonOptions, setTmpPatreonOptions] = useState(patreonOptions || {});
  const [tmpTmdbOptions, setTmpTmdbOptions] = useState(tmdbOptions || {});

  const [exhentaiConfigOpen, setExhentaiConfigOpen] = useState(false);
  const [dlsiteConfigOpen, setDlsiteConfigOpen] = useState(false);
  const [steamConfigOpen, setSteamConfigOpen] = useState(false);
  const [bangumiConfigOpen, setBangumiConfigOpen] = useState(false);

  const [validatingCookies, setValidatingCookies] = useState<{
    [key: string]: boolean;
  }>({});
  const [cookieValidationResults, setCookieValidationResults] = useState<{
    [key: string]: "succeed" | "failed";
  }>({});
  // Whether a sign-in capture window can open *here*. The server answers it —
  // it needs a desktop and it needs to be this person's — which also covers the
  // desktop app showing a server it manages, whose relay opens the window here. The
  // old test
  // (runtime mode is not Docker) described the server's machine, so a browser on
  // another device was offered a button that opened a window on someone else's
  // screen.
  const isDesktopApp = useCookieCaptureAvailable();
  const [capturingCookies, setCapturingCookies] = useState<{ [key: string]: boolean }>({});

  useEffect(() => {
    setTmpBilibiliOptions(JSON.parse(JSON.stringify(bilibiliOptions || {})));
  }, [bilibiliOptions]);

  useEffect(() => {
    setTmpPixivOptions(JSON.parse(JSON.stringify(pixivOptions || {})));
  }, [pixivOptions]);

  useEffect(() => {
    setTmpSoulPlusOptions(JSON.parse(JSON.stringify(soulPlusOptions || {})));
  }, [soulPlusOptions]);

  useEffect(() => {
    setTmpBangumiOptions(JSON.parse(JSON.stringify(bangumiOptions || {})));
  }, [bangumiOptions]);

  useEffect(() => {
    setTmpCienOptions(JSON.parse(JSON.stringify(cienOptions || {})));
  }, [cienOptions]);

  useEffect(() => {
    setTmpFanboxOptions(JSON.parse(JSON.stringify(fanboxOptions || {})));
  }, [fanboxOptions]);

  useEffect(() => {
    setTmpFantiaOptions(JSON.parse(JSON.stringify(fantiaOptions || {})));
  }, [fantiaOptions]);

  useEffect(() => {
    setTmpPatreonOptions(JSON.parse(JSON.stringify(patreonOptions || {})));
  }, [patreonOptions]);

  useEffect(() => {
    setTmpTmdbOptions(JSON.parse(JSON.stringify(tmdbOptions || {})));
  }, [tmdbOptions]);

  const validateCookie = (thirdParty: string, cookie: string, target: CookieValidatorTarget) => {
    setValidatingCookies((prev) => ({ ...prev, [thirdParty]: true }));
    BApi.tool
      .validateCookie({
        cookie,
        target,
      })
      .then((r) => {
        if (r.code) {
          setCookieValidationResults((prev) => ({ ...prev, [thirdParty]: "failed" }));
          toast.danger(`${t<string>("configuration.thirdParty.invalidCookie")}:${r.message}`);
        } else {
          setCookieValidationResults((prev) => ({ ...prev, [thirdParty]: "succeed" }));
        }
      })
      .finally(() => {
        setValidatingCookies((prev) => ({ ...prev, [thirdParty]: false }));
      });
  };

  const renderDownloaderOptions = (
    options: any,
    setOptions: (opts: any) => void,
    saveApi: any,
    thirdPartyName: string,
  ) => (
    <div className="space-y-4">
      <div>
        <Textarea
          label="Cookie"
          size="sm"
          value={options.cookie || ""}
          onValueChange={(v) => {
            setOptions({
              ...options,
              cookie: v,
            });
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Input
          label={t<string>("thirdPartyConfig.label.maxConcurrency")}
          size="sm"
          type="number"
          value={String(options.maxConcurrency || 1)}
          onValueChange={(v) => {
            setOptions({
              ...options,
              maxConcurrency: Number(v) || 1,
            });
          }}
        />
        <Input
          label={t<string>("thirdPartyConfig.label.requestInterval")}
          size="sm"
          type="number"
          value={String(options.requestInterval ?? 1000)}
          onValueChange={(v) => {
            setOptions({
              ...options,
              requestInterval: v === "" ? 1000 : Number(v),
            });
          }}
        />
      </div>
      <SourceDefaultDownloadPathField
        thirdPartyId={downloaderThirdPartyIds[thirdPartyName]}
        value={options.defaultPath}
        onChange={(path) => setOptions({ ...options, defaultPath: path })}
      />
      <div>
        <Input
          label={t<string>("thirdPartyConfig.label.namingConvention")}
          size="sm"
          value={options.namingConvention || ""}
          onValueChange={(v) => {
            setOptions({
              ...options,
              namingConvention: v,
            });
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Input
          label={t<string>("thirdPartyConfig.label.maxRetries")}
          size="sm"
          type="number"
          value={String(options.maxRetries || 0)}
          onValueChange={(v) => {
            setOptions({
              ...options,
              maxRetries: Number(v) || 0,
            });
          }}
        />
        <Input
          label="Request Timeout (ms)"
          size="sm"
          type="number"
          value={String(options.requestTimeout || 0)}
          onValueChange={(v) => {
            setOptions({
              ...options,
              requestTimeout: Number(v) || 0,
            });
          }}
        />
      </div>
      <div className="operations flex gap-2">
        <Button
          color="primary"
          size="sm"
          onPress={() => {
            applyPatches(saveApi, options);
          }}
        >
          {t<string>("common.action.save")}
        </Button>
        {options.cookie && (
          <Button
            color={
              cookieValidationResults[thirdPartyName] === "succeed"
                ? "success"
                : cookieValidationResults[thirdPartyName] === "failed"
                  ? "danger"
                  : "default"
            }
            disabled={!options.cookie?.length || validatingCookies[thirdPartyName]}
            isLoading={validatingCookies[thirdPartyName]}
            size="sm"
            startContent={
              cookieValidationResults[thirdPartyName] === "succeed" ? (
                <AiOutlineCheck />
              ) : cookieValidationResults[thirdPartyName] === "failed" ? (
                <AiOutlineClose />
              ) : undefined
            }
            variant="flat"
            onPress={() => {
              const validatorMap: { [key: string]: CookieValidatorTarget } = {
                bilibili: CookieValidatorTarget.BiliBili,
                exhentai: CookieValidatorTarget.ExHentai,
                pixiv: CookieValidatorTarget.Pixiv,
                fanbox: CookieValidatorTarget.Fanbox,
                fantia: CookieValidatorTarget.Fantia,
                cien: CookieValidatorTarget.Cien,
                patreon: CookieValidatorTarget.Patreon,
              };

              const target = validatorMap[thirdPartyName.toLowerCase()];

              if (target) {
                validateCookie(thirdPartyName, options.cookie, target);
              }
            }}
          >
            {t<string>("configuration.thirdParty.validateCookie")}
          </Button>
        )}
        {isDesktopApp &&
          (() => {
            const captureMap: { [key: string]: CookieValidatorTarget } = {
              bilibili: CookieValidatorTarget.BiliBili,
              exhentai: CookieValidatorTarget.ExHentai,
              pixiv: CookieValidatorTarget.Pixiv,
              fanbox: CookieValidatorTarget.Fanbox,
              fantia: CookieValidatorTarget.Fantia,
              cien: CookieValidatorTarget.Cien,
              patreon: CookieValidatorTarget.Patreon,
            };
            const target = captureMap[thirdPartyName.toLowerCase()];

            if (!target) return null;

            return (
              <Button
                color="secondary"
                isLoading={capturingCookies[thirdPartyName]}
                size="sm"
                variant="flat"
                onPress={async () => {
                  setCapturingCookies((prev) => ({ ...prev, [thirdPartyName]: true }));
                  try {
                    const rsp = await BApi.tool.captureCookie({ target });

                    if (!rsp.code && rsp.data) {
                      setOptions({ ...options, cookie: rsp.data });
                    } else {
                      notifyCookieCaptureDismissal(rsp);
                    }
                  } finally {
                    setCapturingCookies((prev) => ({ ...prev, [thirdPartyName]: false }));
                  }
                }}
              >
                {t("resourceSource.accounts.loginToImport")}
              </Button>
            );
          })()}
      </div>
    </div>
  );

  const thirdPartySettings = [
    {
      key: "bilibili",
      label: "Bilibili",
      tip: "Configure Bilibili downloader settings including cookie authentication and download parameters.",
      content: renderDownloaderOptions(
        tmpBilibiliOptions,
        setTmpBilibiliOptions,
        BApi.options.patchBilibiliOptions,
        "bilibili",
      ),
    },
    {
      key: "exhentai",
      label: "ExHentai",
      tip: "Configure ExHentai downloader settings. Cookie is required for authentication.",
      content: (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="flat" onPress={() => setExhentaiConfigOpen(true)}>
              {t("configuration.thirdParty.configure")}
            </Button>
            {exhentaiConfigOpen && (
              <ExHentaiConfig fields="all" onDestroyed={() => setExhentaiConfigOpen(false)} />
            )}
          </div>
          <DownloaderOptionsConfig
            hideCookie
            cookieValidatorTarget={CookieValidatorTarget.ExHentai}
            options={exhentaiOptions}
            patchApi={BApi.options.patchExHentaiOptions}
            thirdPartyId={ThirdPartyId.ExHentai}
          />
        </div>
      ),
    },
    {
      key: "pixiv",
      label: "Pixiv",
      tip: "Configure Pixiv downloader settings including authentication and download parameters.",
      content: renderDownloaderOptions(
        tmpPixivOptions,
        setTmpPixivOptions,
        BApi.options.patchPixivOptions,
        "pixiv",
      ),
    },
    {
      key: "soulplus",
      label: "SoulPlus",
      tip: "Configure SoulPlus settings including cookie authentication and auto-buy threshold.",
      content: (
        <div className="space-y-4">
          <div>
            <Input
              label="Cookie"
              size="sm"
              value={tmpSoulPlusOptions.cookie || ""}
              onValueChange={(v) => {
                setTmpSoulPlusOptions({
                  ...tmpSoulPlusOptions,
                  cookie: v,
                });
              }}
            />
          </div>
          <div>
            <Input
              label={t<string>("thirdPartyConfig.label.autoBuyThreshold")}
              size="sm"
              type="number"
              value={String(tmpSoulPlusOptions.autoBuyThreshold || 0)}
              onValueChange={(v) => {
                setTmpSoulPlusOptions({
                  ...tmpSoulPlusOptions,
                  autoBuyThreshold: Number(v) || 0,
                });
              }}
            />
          </div>
          <div className="operations">
            <Button
              color="primary"
              size="sm"
              onPress={() => {
                applyPatches(BApi.options.patchSoulPlusOptions, tmpSoulPlusOptions);
              }}
            >
              {t<string>("common.action.save")}
            </Button>
          </div>
        </div>
      ),
    },
    {
      key: "bangumi",
      label: "Bangumi",
      tip: "Configure Bangumi settings including request parameters and authentication.",
      content: (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="flat" onPress={() => setBangumiConfigOpen(true)}>
              {t("configuration.thirdParty.configure")} ({bangumiOptions?.accounts?.length || 0})
            </Button>
            <SimpleThirdPartyConfig
              accounts={bangumiOptions?.accounts || []}
              cookieCaptureTarget={CookieValidatorTarget.Bangumi}
              cookieValidatorTarget={CookieValidatorTarget.Bangumi}
              isOpen={bangumiConfigOpen}
              title="Bangumi"
              onClose={() => setBangumiConfigOpen(false)}
              onSave={async (accounts) => {
                await BApi.options.patchBangumiOptions({ accounts });
                useBangumiOptionsStore.getState().update({ accounts });
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input
              label={t<string>("thirdPartyConfig.label.maxConcurrency")}
              size="sm"
              type="number"
              value={String(tmpBangumiOptions.maxConcurrency || 1)}
              onValueChange={(v) => {
                setTmpBangumiOptions({
                  ...tmpBangumiOptions,
                  maxConcurrency: Number(v) || 1,
                });
              }}
            />
            <Input
              label={t<string>("thirdPartyConfig.label.requestInterval")}
              size="sm"
              type="number"
              value={String(tmpBangumiOptions.requestInterval ?? 1000)}
              onValueChange={(v) => {
                setTmpBangumiOptions({
                  ...tmpBangumiOptions,
                  requestInterval: v === "" ? 1000 : Number(v),
                });
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="User Agent"
              size="sm"
              value={tmpBangumiOptions.userAgent || ""}
              onValueChange={(v) => {
                setTmpBangumiOptions({
                  ...tmpBangumiOptions,
                  userAgent: v,
                });
              }}
            />
            <Input
              label="Referer"
              size="sm"
              value={tmpBangumiOptions.referer || ""}
              onValueChange={(v) => {
                setTmpBangumiOptions({
                  ...tmpBangumiOptions,
                  referer: v,
                });
              }}
            />
          </div>
          <div className="operations">
            <Button
              color="primary"
              size="sm"
              onPress={() => {
                applyPatches(BApi.options.patchBangumiOptions, {
                  maxConcurrency: tmpBangumiOptions.maxConcurrency,
                  requestInterval: tmpBangumiOptions.requestInterval,
                  userAgent: tmpBangumiOptions.userAgent,
                  referer: tmpBangumiOptions.referer,
                  headers: tmpBangumiOptions.headers,
                });
              }}
            >
              {t<string>("common.action.save")}
            </Button>
          </div>
        </div>
      ),
    },
    {
      key: "cien",
      label: "Cien",
      tip: "Configure Cien downloader settings including authentication and download parameters.",
      content: renderDownloaderOptions(
        tmpCienOptions,
        setTmpCienOptions,
        BApi.options.patchCienOptions,
        "cien",
      ),
    },
    {
      key: "steam",
      label: "Steam",
      tip: "Configure Steam settings including API key, language, and metadata sync.",
      content: (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="flat" onPress={() => setSteamConfigOpen(true)}>
              {t("configuration.thirdParty.configure")}
            </Button>
            {steamConfigOpen && (
              <SteamConfig fields="all" onDestroyed={() => setSteamConfigOpen(false)} />
            )}
          </div>
        </div>
      ),
    },
    {
      key: "dlsite",
      label: "DLsite",
      tip: "Configure DLsite downloader settings including authentication and download parameters.",
      content: (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="flat" onPress={() => setDlsiteConfigOpen(true)}>
              {t("configuration.thirdParty.configure")}
            </Button>
            {dlsiteConfigOpen && (
              <DLsiteConfig fields="all" onDestroyed={() => setDlsiteConfigOpen(false)} />
            )}
          </div>
          <DownloaderOptionsConfig
            hideCookie
            options={dlsiteOptions}
            patchApi={BApi.options.patchDLsiteOptions}
            thirdPartyId={ThirdPartyId.DLsite}
          />
        </div>
      ),
    },
    {
      key: "fanbox",
      label: "Fanbox",
      tip: "Configure Fanbox downloader settings including authentication and download parameters.",
      content: renderDownloaderOptions(
        tmpFanboxOptions,
        setTmpFanboxOptions,
        BApi.options.patchFanboxOptions,
        "fanbox",
      ),
    },
    {
      key: "fantia",
      label: "Fantia",
      tip: "Configure Fantia downloader settings including authentication and download parameters.",
      content: renderDownloaderOptions(
        tmpFantiaOptions,
        setTmpFantiaOptions,
        BApi.options.patchFantiaOptions,
        "fantia",
      ),
    },
    {
      key: "patreon",
      label: "Patreon",
      tip: "Configure Patreon downloader settings including authentication and download parameters.",
      content: renderDownloaderOptions(
        tmpPatreonOptions,
        setTmpPatreonOptions,
        BApi.options.patchPatreonOptions,
        "patreon",
      ),
    },
    {
      key: "tmdb",
      label: "TMDB",
      tip: "Configure TMDB (The Movie Database) settings including API key and request parameters.",
      content: (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Input
              label={t<string>("thirdPartyConfig.label.maxConcurrency")}
              size="sm"
              type="number"
              value={String(tmpTmdbOptions.maxConcurrency || 1)}
              onValueChange={(v) => {
                setTmpTmdbOptions({
                  ...tmpTmdbOptions,
                  maxConcurrency: Number(v) || 1,
                });
              }}
            />
            <Input
              label={t<string>("thirdPartyConfig.label.requestInterval")}
              size="sm"
              type="number"
              value={String(tmpTmdbOptions.requestInterval ?? 1000)}
              onValueChange={(v) => {
                setTmpTmdbOptions({
                  ...tmpTmdbOptions,
                  requestInterval: v === "" ? 1000 : Number(v),
                });
              }}
            />
          </div>
          <div>
            <Input
              label="API Key"
              size="sm"
              value={tmpTmdbOptions.apiKey || ""}
              onValueChange={(v) => {
                setTmpTmdbOptions({
                  ...tmpTmdbOptions,
                  apiKey: v,
                });
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="User Agent"
              size="sm"
              value={tmpTmdbOptions.userAgent || ""}
              onValueChange={(v) => {
                setTmpTmdbOptions({
                  ...tmpTmdbOptions,
                  userAgent: v,
                });
              }}
            />
            <Input
              label="Referer"
              size="sm"
              value={tmpTmdbOptions.referer || ""}
              onValueChange={(v) => {
                setTmpTmdbOptions({
                  ...tmpTmdbOptions,
                  referer: v,
                });
              }}
            />
          </div>
          <div className="operations">
            <Button
              color="primary"
              size="sm"
              onPress={() => {
                applyPatches(BApi.options.patchTmdbOptions, {
                  maxConcurrency: tmpTmdbOptions.maxConcurrency,
                  requestInterval: tmpTmdbOptions.requestInterval,
                  apiKey: tmpTmdbOptions.apiKey,
                  userAgent: tmpTmdbOptions.userAgent,
                  referer: tmpTmdbOptions.referer,
                  headers: tmpTmdbOptions.headers,
                });
              }}
            >
              {t<string>("common.action.save")}
            </Button>
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="group">
      <div className="settings">
        <Table removeWrapper>
          <TableHeader>
            <TableColumn width={200}>
              {t<string>("configuration.thirdParty.title")}
              &nbsp;
              <BetaChip />
            </TableColumn>
            <TableColumn>&nbsp;</TableColumn>
          </TableHeader>
          <TableBody>
            <TableRow className="hover:bg-[var(--bakaui-overlap-background)]">
              <TableCell colSpan={2}>
                <Accordion variant="splitted">
                  {thirdPartySettings.map((setting) => (
                    <AccordionItem
                      key={setting.key}
                      aria-label={setting.label}
                      title={
                        <div className="flex items-center gap-2">
                          {setting.label}
                          {setting.tip && (
                            <Tooltip
                              color="secondary"
                              content={t<string>(setting.tip)}
                              placement="top"
                            >
                              <AiOutlineQuestionCircle className="text-base" />
                            </Tooltip>
                          )}
                        </div>
                      }
                    >
                      {setting.content}
                    </AccordionItem>
                  ))}
                </Accordion>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

ThirdParty.displayName = "ThirdParty";

export default ThirdParty;
