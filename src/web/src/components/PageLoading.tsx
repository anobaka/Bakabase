import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import Spinner from "@/components/bakaui/components/Spinner";

/** Keep the delay local to the pending view, so fast loads and abandoned routes never flash. */
export default function PageLoading({ fullScreen = false }: { fullScreen?: boolean }) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 150);

    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div
      className={`flex w-full items-center justify-center gap-2 text-sm text-default-500 ${fullScreen ? "h-dvh" : "h-full"}`}
      role="status"
    >
      <Spinner aria-hidden size="md" />
      {t("common.state.loading")}
    </div>
  );
}
