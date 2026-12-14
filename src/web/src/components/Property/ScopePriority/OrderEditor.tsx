import type { PropertyValueScope } from "@/sdk/constants";
import type { Order } from "./scopeOrder";

import { useTranslation } from "react-i18next";
import { AiOutlineClose, AiOutlineDown, AiOutlinePlus, AiOutlineUp } from "react-icons/ai";

import ScopePriorityList, { scopeLabel } from "./ScopePriorityList";

import { Button, Switch } from "@/components/bakaui";

type Props = {
  order: Order;
  used: Set<PropertyValueScope>;
  available: PropertyValueScope[];
  individual: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  disabled: boolean;
  onChange: (next: Order) => void;
};

export default function OrderEditor({
  order,
  used,
  available,
  individual,
  expanded,
  onExpandedChange,
  disabled,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const cutoff = order.findIndex((p, i) => !p.fallbackOnEmpty && i < order.length - 1);
  const scopes = order.map((p) => p.scope);
  const excluded = individual ? available.filter((scope) => !scopes.includes(scope)) : [];
  // An empty source that stops fallback must stay visible even in the compact list.
  const relevant = (scope: PropertyValueScope) =>
    used.has(scope) ||
    order[cutoff]?.scope === scope ||
    (scopes.length === 1 && scopes[0] === scope);
  const hiddenCount = [...scopes, ...excluded].filter((s) => !relevant(s)).length;
  const collapsible = hiddenCount > 0 && scopes.some(relevant);
  const visible = (scope: PropertyValueScope) => !collapsible || expanded || relevant(scope);
  const visibleScopes = scopes.filter(visible);
  const others = excluded.filter(visible);
  const move = (next: PropertyValueScope[]) => {
    // Reorder only visible slots, keeping hidden entries and their fallback flags intact.
    let index = 0;
    const entries = new Map(order.map((p) => [p.scope, p]));

    onChange(order.map((p) => (visible(p.scope) ? entries.get(next[index++])! : p)));
  };

  return (
    <>
      <div className="max-h-72 overflow-y-auto sm:max-h-[min(56vh,530px)]">
        <ScopePriorityList
          actions={
            individual
              ? (scope) => {
                  const index = scopes.indexOf(scope);
                  const isLast = index === order.length - 1;
                  const name = scopeLabel(scope, t);
                  const cutOff = cutoff >= 0 && index > cutoff;

                  return (
                    <>
                      <Button
                        isIconOnly
                        aria-label={t<string>("resource.scopeOrder.remove", { name })}
                        className="h-7 w-7 min-w-7"
                        isDisabled={disabled || order.length === 1}
                        size="sm"
                        title={t<string>("property.scopePreference.removeFromList")}
                        variant="light"
                        onPress={() => onChange(order.filter((p) => p.scope !== scope))}
                      >
                        <AiOutlineClose />
                      </Button>
                      <Switch
                        aria-label={t<string>("resource.scopeOrder.fallback", { name })}
                        isDisabled={disabled || isLast || cutOff}
                        isSelected={!isLast && !cutOff && order[index].fallbackOnEmpty}
                        size="sm"
                        title={t<string>(
                          cutOff
                            ? "property.scopePreference.cutOff"
                            : isLast
                              ? "property.scopePreference.fallbackDisabledOnLast"
                              : "property.scopePreference.fallbackOnEmpty",
                        )}
                        onValueChange={(value) =>
                          onChange(
                            order.map((p) =>
                              p.scope === scope ? { ...p, fallbackOnEmpty: value } : p,
                            ),
                          )
                        }
                      />
                    </>
                  );
                }
              : undefined
          }
          inactive={(scope) => cutoff >= 0 && scopes.indexOf(scope) > cutoff}
          isDisabled={disabled}
          scopes={visibleScopes}
          onChange={move}
        />
        {others.length > 0 && (
          <div className="mt-3 border-t border-divider pt-2">
            <p className="mb-1 text-xs text-default-500">
              {t<string>("resource.scopeOrder.excluded")}
            </p>
            <div className="flex flex-wrap gap-1">
              {others.map((scope) => (
                <Button
                  key={scope}
                  aria-label={t<string>("resource.scopeOrder.add", { name: scopeLabel(scope, t) })}
                  isDisabled={disabled}
                  size="sm"
                  startContent={<AiOutlinePlus />}
                  variant="flat"
                  onPress={() => onChange([...order, { scope, fallbackOnEmpty: true }])}
                >
                  {scopeLabel(scope, t)}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
      {collapsible && (
        <Button
          aria-expanded={expanded}
          className="mt-1 w-full shrink-0 text-default-500"
          isDisabled={disabled}
          size="sm"
          startContent={expanded ? <AiOutlineUp /> : <AiOutlineDown />}
          variant="light"
          onPress={() => onExpandedChange(!expanded)}
        >
          {t<string>(expanded ? "resource.scopeOrder.hideEmpty" : "resource.scopeOrder.showEmpty", {
            count: hiddenCount,
          })}
        </Button>
      )}
    </>
  );
}
