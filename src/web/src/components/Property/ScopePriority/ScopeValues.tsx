import type { PropertyValueScope } from "@/sdk/constants";
import type { PreviewRow } from "./scopeOrder";

import { useTranslation } from "react-i18next";
import { AiOutlineCheck } from "react-icons/ai";

import { useScopeLabel } from "./ScopePriorityList";
import { filledScopes } from "./scopeOrder";

import { Button } from "@/components/bakaui";
import { PropertyPool, PropertyType } from "@/sdk/constants";
import { useResourceCoverProperties } from "@/features/management/useResourceCoverProperties";
import PropertyValueRenderer from "@/components/Property/components/PropertyValueRenderer";
import { convertFromApiValue, serializeStandardValue } from "@/components/StandardValue/helpers";

type Props = {
  row: PreviewRow;
  scopes: PropertyValueScope[];
  expanded: boolean;
  disabled: boolean;
  onUseOnly: (scope: PropertyValueScope) => void;
};

export default function ScopeValues({ row, scopes, disabled, expanded, onUseOnly }: Props) {
  const { t } = useTranslation();
  const scopeLabel = useScopeLabel(t);
  const { pool, id, property, after } = row;
  const definitions = useResourceCoverProperties(pool === PropertyPool.Custom ? [id] : []);
  const definition = definitions.data?.get(id) ?? {
    ...property,
    id,
    pool,
    name: property.name ?? "",
    typeName: PropertyType[property.type],
    poolName: PropertyPool[pool],
  };
  const populated = filledScopes(property);
  const visible = expanded ? scopes : scopes.filter((scope) => populated.includes(scope));

  return (
    <>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t<string>("resource.scopeOrder.sourceValues")}</h3>
        {row.changed && row.before && after && (
          <span className="text-xs text-primary" role="status">
            {scopeLabel(row.before.scope)} → {scopeLabel(after.scope)}
          </span>
        )}
      </div>
      <div className="mt-1 divide-y divide-divider overflow-y-auto">
        {!after && (
          <p className="py-3 text-sm text-default-500" role="status">
            {t<string>(
              populated.length
                ? "property.scopePreference.currentlyBlank"
                : "property.scopePreference.noValues",
            )}
          </p>
        )}
        {visible.map((scope) => {
          const entry = property.values?.find((v) => v.scope === scope);
          const value = entry?.aliasAppliedBizValue ?? entry?.bizValue;
          const label = scopeLabel(scope);

          return (
            <div key={scope} className="relative py-2.5 pr-1">
              <div className="flex min-h-7 items-center gap-2 text-xs">
                <span className="font-medium text-default-600">{label}</span>
                {after?.scope === scope && (
                  <span className="inline-flex items-center gap-1 text-primary">
                    <AiOutlineCheck aria-hidden />
                    {t<string>("resource.scopeOrder.displayed")}
                  </span>
                )}
                <Button
                  aria-label={t<string>("resource.scopeOrder.onlyLabel", { name: label })}
                  className="ml-auto h-7 px-2 text-xs"
                  isDisabled={disabled}
                  size="sm"
                  variant="light"
                  onPress={() => onUseOnly(scope)}
                >
                  {t<string>("resource.scopeOrder.only")}
                </Button>
              </div>
              <div className="mt-1 min-w-0 max-w-full text-sm [overflow-wrap:anywhere] [&>*]:max-w-full">
                <PropertyValueRenderer
                  isReadonly
                  bizValue={serializeStandardValue(
                    convertFromApiValue(value, property.bizValueType),
                    property.bizValueType,
                  )}
                  property={definition}
                  size="sm"
                />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
