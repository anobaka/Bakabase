import ReactDOM from "react-dom/client";
import { lazy, Suspense } from "react";
import { HashRouter } from "react-router-dom";

import "@/styles/globals.css";

import AccessGate from "./features/access/AccessGate";
import ApplicationLoadFailure from "./features/access/ApplicationLoadFailure";
import PageLoading from "./components/PageLoading";

const AppRouter = lazy(() => import("./router").catch(() => ({ default: ApplicationLoadFailure })));

ReactDOM.createRoot(document.getElementById("root")!).render(
  // <React.StrictMode>
  <HashRouter>
    <AccessGate>
      <Suspense fallback={<PageLoading fullScreen />}>
        <AppRouter />
      </Suspense>
    </AccessGate>
  </HashRouter>,
  // </React.StrictMode>,
);
