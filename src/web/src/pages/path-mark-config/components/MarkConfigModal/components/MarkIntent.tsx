import { useTranslation } from "react-i18next";
import { LuBoxes, LuTags, LuLibrary } from "react-icons/lu";

import { Button } from "@/components/bakaui";
import { PathMarkType } from "@/sdk/constants";

const intents = [
  [PathMarkType.Resource, "resource", LuBoxes, "bg-success-100 text-success-700"],
  [PathMarkType.Property, "property", LuTags, "bg-primary-100 text-primary-700"],
  [PathMarkType.MediaLibrary, "library", LuLibrary, "bg-secondary-100 text-secondary-700"],
] as const;

export default function MarkIntent({
  type,
  select,
}: {
  type: PathMarkType;
  select: (type: PathMarkType) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="mb-4 grid grid-cols-3 gap-2">
      {intents.map(([value, key, Icon, color]) => (
        <Button
          key={value}
          aria-pressed={value === type}
          className={
            "h-auto min-w-0 justify-center gap-2 whitespace-normal rounded-xl border px-2 py-2.5 text-left sm:justify-start sm:px-3 " +
            (value === type ? "border-primary bg-primary-50/60" : "border-divider bg-content1")
          }
          variant="light"
          onPress={() => select(value)}
        >
          <span className={"hidden rounded-lg p-2 sm:block " + color}>
            <Icon aria-hidden size={18} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{t("pathMarkGuide." + key)}</span>
            <span className="hidden text-xs font-normal text-default-500 sm:block">
              {t("pathMarkGuide." + key + "Hint")}
            </span>
          </span>
        </Button>
      ))}
    </div>
  );
}
