import type { RouteObject } from "react-router-dom";
import type { RouteMenuItem } from "@/components/routesMenuConfig";
import type { ReactNode } from "react";

import { useRoutes, Navigate, useLocation } from "react-router-dom";
import { useEffect, Suspense, lazy } from "react";

import BakabaseContextProvider from "./components/ContextProvider/BakabaseContextProvider";
import PageLoading from "./components/PageLoading";

import { routesMenuConfig } from "@/components/routesMenuConfig";
import BasicLayout from "@/layouts/BasicLayout";
import BlankLayout from "@/layouts/BlankLayout";
import { buildLogger } from "@/components/utils";
import { trackPageView } from "@/services/Analytics";
import { DEVICE_SWITCH_ROUTE } from "@/features/federation/deviceSwitchRoute";

const DeviceSwitchPage = lazy(() => import("@/features/federation/DeviceSwitchPage"));

const log = buildLogger("App");

function getLayout(layout: string, children: ReactNode): ReactNode {
  switch (layout) {
    case "blank":
      return <BlankLayout>{children}</BlankLayout>;
    case "basic":
    default:
      return <BasicLayout>{children}</BasicLayout>;
  }
}

function flattenRoutes(config: RouteMenuItem[]): RouteObject[] {
  const result: RouteObject[] = [];

  for (const r of config) {
    if (r.children) {
      result.push(...flattenRoutes(r.children));
    }
    if (r.path && r.component) {
      result.push({
        path: r.path,
        element: getLayout(
          r.layout || "basic",
          <Suspense key={r.path} fallback={<PageLoading />}>
            <r.component />
          </Suspense>,
        ),
      });
    }
  }

  return result;
}

export default function AppRouter() {
  const location = useLocation();

  useEffect(() => {
    log("Current route:", location.pathname);
    trackPageView(location.pathname);
  }, [location]);

  const routes = flattenRoutes(routesMenuConfig);

  routes.push({
    path: DEVICE_SWITCH_ROUTE,
    element: (
      <Suspense fallback={<PageLoading fullScreen />}>
        <DeviceSwitchPage />
      </Suspense>
    ),
  });

  routes.push({ path: "*", element: <Navigate replace to="/" /> });

  const content = useRoutes(routes);

  // The landing reads its own bounded context/options requests. The normal provider
  // waits for app startup and would hide the landing's failure and retry controls.
  return location.pathname.replace(/\/+$/, "").toLowerCase() === DEVICE_SWITCH_ROUTE ? (
    content
  ) : (
    <BakabaseContextProvider>{content}</BakabaseContextProvider>
  );
}
