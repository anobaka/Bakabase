import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { AiOutlineLoading3Quarters } from "react-icons/ai";

import { useMediaQuery } from "./map/useMediaQuery";
// The switch route must render while the destination and UI providers are
// unavailable. Keep this lazy entry independent of the HeroUI control bundle.
import { NavigationIcon } from "@/components/bakaui-next/workspace";
import "@/components/bakaui-next/tokens.css";
import "@/components/bakaui-next/base.css";
import { deviceSwitchDestination } from "./deviceSwitchDestination";
import { deviceSwitchPath } from "./deviceSwitchRoute";

import { asideMenuConfig } from "@/layouts/BasicLayout/components/PageNav/components/AntdMenu/menuConfig";
import BApi from "@/sdk/BApi";
import { ClientMode } from "@/sdk/constants";
import i18n from "@/i18n";
import { initAnalytics, trackAnalyticsEvent } from "@/services/Analytics";

export const DEVICE_SWITCH_TIMEOUT_MS = 10_000;

function ResolveDestination({ requestedPath }: { requestedPath: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dark = useMediaQuery("(prefers-color-scheme: dark)");
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => {
      controller.abort();
      if (active) setFailed(true);
    }, DEVICE_SWITCH_TIMEOUT_MS);
    const params = { signal: controller.signal, showErrorToast: false };

    void Promise.all([
      BApi.remoteAccess.getRemoteAccessContext(params),
      BApi.options.getUiOptions(params),
      BApi.options.getAppOptions(params),
    ])
      .then(([context, options, app]) => {
        if (!active || controller.signal.aborted) return;
        const data = context.data;

        // An unanswered context is not the default all-in-one capability. Likewise,
        // a failed options read cannot be treated as an empty custom menu layout.
        if (
          context.code ||
          options.code ||
          app.code ||
          !data ||
          typeof data.isLocal !== "boolean" ||
          ![ClientMode.AllInOne, ClientMode.RemoteBrowser, ClientMode.PureClient].includes(
            data.clientMode,
          ) ||
          data.serverReachable === false ||
          !options.data ||
          typeof options.data !== "object" ||
          Array.isArray(options.data) ||
          typeof app.data?.language !== "string" ||
          !app.data.language.trim()
        )
          throw new Error("Could not read the destination navigation context");

        const isPureClient = data.clientMode === ClientMode.PureClient;
        void initAnalytics({
          enabled: app.data.enableAnonymousDataTracking,
          contextKey: data.serverId ?? undefined,
          clientMode: data.clientMode,
        }).then(() => {
          trackAnalyticsEvent("server_switch_result", {
            target_kind: isPureClient ? "managed" : "local",
            outcome: "success",
          });
        });
        // The normal provider applies this language after startup. Resolve directory
        // names with that same language without mounting it or changing global state.
        const translate = i18n.getFixedT(app.data!.language);

        setTarget(
          deviceSwitchDestination(
            requestedPath,
            asideMenuConfig,
            options.data.navigationLayout,
            {
              isPureClient,
              isLocalNode: !isPureClient && (data.federationAvailable ?? data.isLocal),
            },
            (key) => translate<string>(key),
          ),
        );
      })
      .catch(() => {
        if (active) setFailed(true);
        controller.abort();
      })
      .finally(() => clearTimeout(timer));

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestedPath, attempt]);

  if (target !== undefined) return <Navigate replace to={target} />;

  return (
    <main
      className="bk-root flex min-h-screen items-center justify-center p-6"
      data-bk-theme={dark ? "dark" : "light"}
      data-bk-density="standard"
    >
      <div className="bk-page-surface flex max-w-md flex-col items-center gap-4 p-6 text-center">
        <NavigationIcon name="devices" size={36} />
        {failed ? (
          <>
            <p role="alert">{t("federation.switcher.destinationFailed")}</p>
            <div className="bk-page-toolbar">
              <button
                className="bk-btn"
                data-bk-intent="primary"
                type="button"
                onClick={() => {
                  setFailed(false);
                  setAttempt((value) => value + 1);
                }}
              >
                {t("federation.retry")}
              </button>
              <button
                className="bk-btn"
                type="button"
                onClick={() => navigate("/", { replace: true })}
              >
                {t("federation.switcher.goHome")}
              </button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 text-sm" role="status">
            <AiOutlineLoading3Quarters aria-hidden className="animate-spin" />
            {t("federation.switcher.resolvingDestination")}
          </div>
        )}
      </div>
    </main>
  );
}

/** Lazy, blank route: no resource page or business provider mounts before resolution. */
export default function DeviceSwitchPage() {
  const { search } = useLocation();
  const paths = new URLSearchParams(search).getAll("path");
  const requestedPath = deviceSwitchPath(paths.length === 1 ? paths[0] : undefined);

  return <ResolveDestination key={search} requestedPath={requestedPath} />;
}
