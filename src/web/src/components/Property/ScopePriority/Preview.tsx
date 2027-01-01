import type { PreviewRow, PropertyKey } from "./scopeOrder";

import { useTranslation } from "react-i18next";
import { AiOutlineArrowRight, AiOutlineRight } from "react-icons/ai";

import { useScopeLabel } from "./ScopePriorityList";
import { filledScopes, keyOf } from "./scopeOrder";

import { Button } from "@/components/bakaui";
import StandardValueRenderer from "@/components/StandardValue/ValueRenderer";
import { PropertyType } from "@/sdk/constants";

type Props = {
  rows: PreviewRow[];
  global: boolean;
  disabled: boolean;
  onSelect: (property: PropertyKey) => void;
};

export default function Preview({ rows, global, disabled, onSelect }: Props) {
  const { t } = useTranslation();
  const scopeLabel = useScopeLabel(t);
  const visible = rows.filter((row) => filledScopes(row.property).length > 0);
  const changed = visible.filter((row) => row.changed).length;

  return (
    <>
      <div className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t<string>("resource.scopeOrder.preview")}</h3>
        <span
          aria-live="polite"
          className={`text-xs ${changed ? "text-primary" : "text-default-500"}`}
        >
          {t<string>(changed ? "resource.scopeOrder.changed" : "resource.scopeOrder.unchanged", {
            count: changed,
          })}
        </span>
      </div>
      <div className="mt-1 divide-y divide-divider overflow-y-auto">
        {visible.map((row) => {
          const { property, before, after, source, changed } = row;
          const value = after?.aliasAppliedBizValue ?? after?.bizValue;
          const rule = source === "global" || (!global && source === "resource") ? null : source;
          const editLabel = t<string>(
            global ? "resource.scopeOrder.editGlobalProperty" : "resource.scopeOrder.editProperty",
            { name: property.name },
          );

          return (
            <div key={keyOf(row)} className="group relative py-2.5 pr-8">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="mr-auto font-medium text-default-600 [overflow-wrap:anywhere]">
                  {property.name}
                </span>
                {rule && (
                  <span className="rounded bg-default-100 px-1.5 py-0.5 text-default-600">
                    {t<string>(`resource.scopeOrder.${rule}`)}
                  </span>
                )}
                {changed && before && (
                  <span className="inline-flex items-center gap-2 text-default-400">
                    {scopeLabel(before.scope)}
                    <AiOutlineArrowRight aria-hidden />
                  </span>
                )}
                {changed && !after && (
                  <span className="font-medium text-warning">
                    {t<string>("resource.scopeOrder.blank")}
                  </span>
                )}
                {after && (
                  <span className={changed ? "font-medium text-primary" : "text-default-500"}>
                    {scopeLabel(after.scope)}
                  </span>
                )}
              </div>
              <div className="mt-1 line-clamp-2 text-sm [overflow-wrap:anywhere]">
                {!after ? (
                  t<string>("property.scopePreference.currentlyBlank")
                ) : property.type === PropertyType.Attachment ? (
                  t<string>("resource.scopeOrder.files", { count: value.length })
                ) : (
                  <StandardValueRenderer
                    propertyType={property.type}
                    type={property.bizValueType}
                    value={value}
                    variant="light"
                  />
                )}
              </div>
              <Button
                isIconOnly
                aria-label={editLabel}
                className="absolute right-0 top-1/2 h-7 w-7 min-w-7 -translate-y-1/2 text-default-400 group-hover:text-primary"
                isDisabled={disabled}
                size="sm"
                title={editLabel}
                variant="light"
                onPress={() => onSelect({ pool: row.pool, id: row.id })}
              >
                <AiOutlineRight aria-hidden />
              </Button>
            </div>
          );
        })}
        {!visible.length && (
          <p className="py-4 text-sm text-default-500">{t<string>("resource.scopeOrder.empty")}</p>
        )}
      </div>
    </>
  );
}
