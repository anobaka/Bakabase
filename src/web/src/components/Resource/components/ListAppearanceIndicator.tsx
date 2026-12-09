import { useTranslation } from "react-i18next";
import { TbEyeCheck, TbEyeDotted } from "react-icons/tb";

import { Tooltip } from "@/components/bakaui";

export function ListAppearanceIcon({ seen }: { seen: boolean }) {
  const Icon = seen ? TbEyeCheck : TbEyeDotted;

  return <Icon aria-hidden />;
}

export default function ListAppearanceIndicator({
  seen,
  className,
}: {
  seen: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const state = t<string>(seen ? "resource.seenInList.yes" : "resource.seenInList.no");
  const hint = t<string>("resource.seenInList.coverHint", { state });

  return (
    <Tooltip focusableTrigger className="max-w-72" content={hint} trigger="focus">
      <span aria-label={state} className={className} role="img" title={hint}>
        <ListAppearanceIcon seen={seen} />
      </span>
    </Tooltip>
  );
}
