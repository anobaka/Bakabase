import type { CookieValidatorTarget, ThirdPartyId } from "@/sdk/constants";
import type { PluginUiDescriptor } from "@/stores/plugins";

import CookieDownloaderConfigPanel from "../base/CookieDownloaderConfigPanel";

import BApi from "@/sdk/BApi";
import { CookieValidatorTarget as Validators, ThirdPartyId as Sites } from "@/sdk/constants";
import { optionsStores } from "@/stores/options";

export function CookieDownloadPanel({
  plugin,
  site,
}: {
  plugin: PluginUiDescriptor;
  site: ThirdPartyId;
}) {
  const name = Sites[site];
  const key = name.charAt(0).toLowerCase() + name.slice(1) + "Options";
  const useOptions = optionsStores[key as keyof typeof optionsStores];
  const patch = BApi.options[`patch${name}Options` as keyof typeof BApi.options];

  if (!useOptions || !patch || !Validators[site as number]) return null;

  return (
    <CookieOptions
      key={key}
      name={plugin.effectiveDisplayName}
      patch={patch as (value: unknown) => Promise<unknown>}
      site={site}
      useOptions={useOptions}
    />
  );
}

function CookieOptions({
  name,
  site,
  useOptions,
  patch,
}: {
  name: string;
  site: ThirdPartyId;
  useOptions: (typeof optionsStores)[keyof typeof optionsStores];
  patch: (value: unknown) => Promise<unknown>;
}) {
  const state = useOptions();
  const target = site as number as CookieValidatorTarget;

  return (
    <CookieDownloaderConfigPanel
      cookieCaptureTarget={target}
      cookieValidatorTarget={target}
      fields="all"
      options={state.data}
      patch={state.patch}
      patchApi={patch}
      thirdPartyId={site}
      title={name}
    />
  );
}
