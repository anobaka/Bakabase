"use client";

import type {
  EnhancerDescriptor,
  EnhancerFullOptions,
} from "@/components/EnhancerSelectorV2/models";
import type { DestroyableProps } from "@/components/bakaui/types";
import type { BakabaseAbstractionsModelsDomainEnhancerFullOptions } from "@/sdk/Api";
import type { PropertyRow, SourceState } from "./utils";
import type { IProperty } from "@/components/Property/models";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  AiOutlineCloudServer,
  AiOutlineInfoCircle,
  AiOutlineSetting,
  AiOutlineWarning,
} from "react-icons/ai";
import { ExperimentOutlined } from "@ant-design/icons";

import { useProfileModalSave } from "../useProfileModalSave";

import {
  buildSourceStates,
  convertStatesToEnhancerOptions,
  extractEnhancerLevelConfigs,
  getGroupEnabledCount,
  getEnhancerEnabledCount,
  getPropertyRowsForEnhancerIds,
  getDynamicEnhancersForEnhancerIds,
  getEnhancerIdsForGroups,
  enhancerNeedsConfig,
  getRowBinding,
  isRowEnabledButUnbound,
  sourceKey,
  groupEnhancers,
  groupOrder,
  PropertyGroup,
  getGroupsForEnabledEnhancers,
} from "./utils";
import EnhancerValidationModal from "./EnhancerValidationModal";

import {
  Button,
  Card,
  CardBody,
  Checkbox,
  Chip,
  Modal,
  Popover,
  Radio,
  RadioGroup,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  Tooltip,
  Select,
} from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import {
  CoverSelectOrder,
  EnhancerId,
  EnhancerTargetOptionsItem,
  PropertyPool,
} from "@/sdk/constants";
import BriefEnhancer from "@/components/Chips/Enhancer/BriefEnhancer";
import EnhancerIcon from "@/components/EnhancerIcon";
import PropertyTypeIcon from "@/components/Property/components/PropertyTypeIcon";
import PropertyMatcher from "@/components/PropertyMatcher";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import EnhancerOptionsModal from "@/components/EnhancerSelectorV2/components/EnhancerOptionsModal";
import PluginSettings from "@/components/ThirdPartyConfig/PluginSettings";
import { ProviderSlotKind } from "@/stores/plugins";
import {
  pluginForSlot,
  presentation,
  useContributions,
} from "@/components/PluginHost/contributions";

type ApiEnhancerOptions = BakabaseAbstractionsModelsDomainEnhancerFullOptions;

type Props = {
  enhancerOptions?: ApiEnhancerOptions[];
  /** Explicit resource-owner catalog; never resolves foreign IDs against the executor. */
  propertyCatalog?: IProperty[];
  /** Optional callback invoked after saving when the user opts to run enhancement immediately. */
  onRunAfterSave?: () => void;
  onSubmit?: (options: ApiEnhancerOptions[]) => any;
} & DestroyableProps;

const EnhancementConfigPanel = ({
  enhancerOptions: propEnhancerOptions,
  propertyCatalog,
  onRunAfterSave,
  onSubmit,
  onDestroyed,
}: Props) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  const plugins = useContributions();
  const editor = useProfileModalSave(onSubmit, t("resourceProfile.editor.saveFailed"));
  const [descriptors, setDescriptors] = useState<EnhancerDescriptor[]>([]);
  const [sourceStates, setSourceStates] = useState<Map<string, SourceState>>(new Map());
  const [enhancerLevelConfigs, setEnhancerLevelConfigs] = useState<
    Map<EnhancerId, Partial<ApiEnhancerOptions>>
  >(new Map());
  const [selectedGroups, setSelectedGroups] = useState<Set<PropertyGroup>>(
    new Set([PropertyGroup.General]),
  );
  const [selectedEnhancers, setSelectedEnhancers] = useState<Set<EnhancerId>>(new Set());
  // Cache of loaded properties for display in PropertyMatcher
  const [propertyCache, setPropertyCache] = useState<Map<string, IProperty>>(new Map());
  const [autoBinding, setAutoBinding] = useState(false);
  const [runImmediately, setRunImmediately] = useState(false);
  const [inactiveSavedOptions, setInactiveSavedOptions] = useState<ApiEnhancerOptions[]>([]);

  useEffect(() => {
    BApi.enhancer.getAllEnhancerDescriptors().then((r) => {
      const descs = (r.data || []) as EnhancerDescriptor[];
      const activeIds = new Set(descs.map((d) => d.id));

      setDescriptors(descs);
      const existingConfig = propEnhancerOptions ?? [];
      const activeExisting = existingConfig.filter((c) => activeIds.has(c.enhancerId));
      const inactiveExisting = existingConfig.filter((c) => !activeIds.has(c.enhancerId));
      const states = buildSourceStates(descs, activeExisting);

      setInactiveSavedOptions(inactiveExisting);
      setSourceStates(states);
      setEnhancerLevelConfigs(extractEnhancerLevelConfigs(activeExisting));

      // Auto-select groups that contain already-configured enhancers
      setSelectedGroups(getGroupsForEnabledEnhancers(states));

      // Load bound properties into cache
      const propertyIds = new Map<PropertyPool, Set<number>>();

      for (const [, state] of states) {
        if (state.targetMapping) {
          const ids = propertyIds.get(state.targetMapping.pool) ?? new Set();

          ids.add(state.targetMapping.id);
          propertyIds.set(state.targetMapping.pool, ids);
        }
      }
      const pools = [...propertyIds.keys()];

      if (propertyCatalog) {
        setPropertyCache(
          new Map(propertyCatalog.map((property) => [`${property.pool}:${property.id}`, property])),
        );
      } else if (pools.length > 0) {
        Promise.all(pools.map((pool) => BApi.property.getPropertiesByPool(pool))).then(
          (results) => {
            const cache = new Map<string, IProperty>();

            for (const res of results) {
              for (const p of (res.data ?? []) as IProperty[]) {
                cache.set(`${p.pool}:${p.id}`, p);
              }
            }
            setPropertyCache(cache);
          },
        );
      }
    });
  }, []);

  const visibleGroupOrder = useMemo(() => {
    if (descriptors.length === 0) return groupOrder;
    const activeIds = new Set(descriptors.map((d) => d.id));

    return groupOrder.filter(
      (group) =>
        group === PropertyGroup.General ||
        groupEnhancers(group, plugins).some((enhancerId) => activeIds.has(enhancerId)),
    );
  }, [descriptors, plugins]);

  const selectedGroupsArray = useMemo(() => [...selectedGroups], [selectedGroups]);

  // Combined enhancer IDs from both group selection and direct enhancer selection
  const selectedEnhancerIds = useMemo(() => {
    const ids = getEnhancerIdsForGroups(selectedGroupsArray);

    for (const id of selectedEnhancers) {
      ids.add(id);
    }

    return ids;
  }, [selectedGroupsArray, selectedEnhancers, plugins]);

  const hasSelection = selectedGroups.size > 0 || selectedEnhancers.size > 0;

  // Derived data for combined selection
  const currentProperties = useMemo(
    () => getPropertyRowsForEnhancerIds(selectedEnhancerIds, sourceStates),
    [selectedEnhancerIds, sourceStates],
  );

  const dynamicEnhancers = useMemo(
    () => getDynamicEnhancersForEnhancerIds(selectedEnhancerIds, descriptors),
    [selectedEnhancerIds, descriptors],
  );

  // Toggle group selection
  const toggleGroup = useCallback((group: PropertyGroup) => {
    setSelectedGroups((prev) => {
      const next = new Set(prev);

      if (next.has(group)) {
        next.delete(group);
      } else {
        next.add(group);
      }

      return next;
    });
  }, []);

  // Toggle direct enhancer selection
  const toggleEnhancer = useCallback((enhancerId: EnhancerId) => {
    setSelectedEnhancers((prev) => {
      const next = new Set(prev);

      if (next.has(enhancerId)) {
        next.delete(enhancerId);
      } else {
        next.add(enhancerId);
      }

      return next;
    });
  }, []);

  // Toggle a single source
  const toggleSource = useCallback((stateKey: string) => {
    setSourceStates((prev) => {
      const next = new Map(prev);
      const state = next.get(stateKey);

      if (state) {
        next.set(stateKey, { ...state, enabled: !state.enabled });
      }

      return next;
    });
  }, []);

  // Update config for a source
  const updateSourceConfig = useCallback(
    (stateKey: string, configPatch: Partial<SourceState["config"]>) => {
      setSourceStates((prev) => {
        const next = new Map(prev);
        const state = next.get(stateKey);

        if (state) {
          next.set(stateKey, {
            ...state,
            config: { ...state.config, ...configPatch },
          });
        }

        return next;
      });
    },
    [],
  );

  // Toggle all sources in the selected groups
  const toggleAllInSelectedGroups = useCallback(
    (enabled: boolean) => {
      setSourceStates((prev) => {
        const next = new Map(prev);

        for (const [key, state] of next) {
          if (selectedEnhancerIds.has(state.enhancerId)) {
            next.set(key, { ...state, enabled });
          }
        }

        return next;
      });
    },
    [selectedEnhancerIds],
  );

  // Bind a property to all sources in a row
  const bindPropertyToRow = useCallback((row: PropertyRow, property: IProperty) => {
    setSourceStates((prev) => {
      const next = new Map(prev);

      for (const source of row.sources) {
        const state = next.get(source.stateKey);

        if (state) {
          next.set(source.stateKey, {
            ...state,
            targetMapping: { pool: property.pool, id: property.id },
          });
        }
      }

      return next;
    });
    setPropertyCache((prev) => {
      const next = new Map(prev);

      next.set(`${property.pool}:${property.id}`, property);

      return next;
    });
  }, []);

  // Unbind property from all sources in a row
  const unbindPropertyFromRow = useCallback((row: PropertyRow) => {
    setSourceStates((prev) => {
      const next = new Map(prev);

      for (const source of row.sources) {
        const state = next.get(source.stateKey);

        if (state) {
          next.set(source.stateKey, {
            ...state,
            targetMapping: undefined,
          });
        }
      }

      return next;
    });
  }, []);

  // Open enhancer config modal (only dynamic targets - static are configured outside)
  const openEnhancerConfig = (enhancer: EnhancerDescriptor) => {
    const currentLevelConfig = enhancerLevelConfigs.get(enhancer.id) ?? {};

    // Only collect dynamic enabled targets for the modal
    const dynamicTargets: {
      target: number;
      dynamicTarget?: string;
      pool?: number;
      propertyId?: number;
      autoBindProperty?: boolean;
      autoMatchMultilevelString?: boolean;
    }[] = [];

    for (const [, state] of sourceStates) {
      if (state.enhancerId === enhancer.id && state.enabled && state.isDynamic) {
        dynamicTargets.push({
          target: state.targetId,
          dynamicTarget: state.dynamicTarget,
          pool: state.targetMapping?.pool,
          propertyId: state.targetMapping?.id,
          autoBindProperty: state.config?.autoBindProperty,
          autoMatchMultilevelString: state.config?.autoMatchMultilevelString,
        });
      }
    }

    // Pass a descriptor with only dynamic targets so the modal won't render FixedTargets
    const dynamicOnlyEnhancer: EnhancerDescriptor = {
      ...enhancer,
      targets: enhancer.targets.filter((t) => t.isDynamic),
    };

    const optionsForModal: EnhancerFullOptions = {
      targetOptions: dynamicTargets.map((dt) => ({
        target: dt.target,
        dynamicTarget: dt.dynamicTarget,
        propertyPool: dt.pool,
        propertyId: dt.propertyId,
        autoBindProperty: dt.autoBindProperty,
        autoMatchMultilevelString: dt.autoMatchMultilevelString,
      })),
      expressions: currentLevelConfig.expressions ?? undefined,
      requirements: (currentLevelConfig.requirements as EnhancerId[]) ?? undefined,
      keywordProperty: currentLevelConfig.keywordProperty as EnhancerFullOptions["keywordProperty"],
      pretreatKeyword: currentLevelConfig.pretreatKeyword ?? undefined,
      bangumiPrioritySubjectType: currentLevelConfig.bangumiPrioritySubjectType ?? undefined,
    };

    createPortal(EnhancerOptionsModal, {
      enhancer: dynamicOnlyEnhancer,
      options: optionsForModal,
      hideBindingAndConfig: true,
      propertyCatalog,
      onSubmit: async (newOptions: EnhancerFullOptions) => {
        setEnhancerLevelConfigs((prev) => {
          const next = new Map(prev);

          next.set(enhancer.id, {
            enhancerId: enhancer.id,
            expressions: newOptions.expressions,
            requirements: newOptions.requirements,
            keywordProperty: newOptions.keywordProperty as ApiEnhancerOptions["keywordProperty"],
            pretreatKeyword: newOptions.pretreatKeyword,
            bangumiPrioritySubjectType: newOptions.bangumiPrioritySubjectType,
          });

          return next;
        });

        if (newOptions.targetOptions) {
          setSourceStates((prev) => {
            const next = new Map(prev);

            const existingDynamicKeys = new Set<string>();

            for (const [key, state] of next) {
              if (state.enhancerId === enhancer.id && state.isDynamic) {
                existingDynamicKeys.add(key);
              }
            }

            const processedKeys = new Set<string>();

            for (const to of newOptions.targetOptions!) {
              const target = enhancer.targets.find((tgt) => tgt.id === to.target);

              if (!target) continue;

              const key = target.isDynamic
                ? sourceKey(enhancer.id, to.target, to.dynamicTarget)
                : sourceKey(enhancer.id, to.target);

              processedKeys.add(key);

              const existing = next.get(key);

              if (existing) {
                // Preserve targetMapping and config from outer panel (inner modal doesn't manage them)
                next.set(key, {
                  ...existing,
                  dynamicTarget: to.dynamicTarget,
                });
              } else if (target.isDynamic && to.dynamicTarget) {
                next.set(key, {
                  enhancerId: enhancer.id,
                  enhancerName: enhancer.name,
                  targetId: to.target,
                  targetDescriptor: target,
                  enabled: true,
                  isDynamic: true,
                  dynamicTarget: to.dynamicTarget,
                });
              }
            }

            for (const key of existingDynamicKeys) {
              if (!processedKeys.has(key)) {
                next.delete(key);
              }
            }

            return next;
          });
        }
      },
    });
  };

  // Open the global AV sources matrix modal. The panel manages its own state and persists
  // changes immediately via /options/av-sources, so user edits affect every resource profile.
  const openAvSourcesConfig = (enhancer: EnhancerDescriptor) => {
    const plugin = pluginForSlot(ProviderSlotKind.Enhancer, enhancer.id, plugins);

    if (!plugin) return;
    createPortal(Modal, {
      defaultVisible: true,
      size: "full",
      title: (
        <div className="flex items-center gap-x-2">
          <BriefEnhancer enhancer={enhancer} />
          <span>{t<string>("enhancementConfig.avSourcesModalTitle")}</span>
        </div>
      ),
      footer: { actions: ["ok"] as ("ok" | "cancel")[] },
      children: <PluginSettings plugin={plugin} />,
    });
  };

  const getCurrentOptions = useCallback(() => {
    return [
      ...convertStatesToEnhancerOptions(sourceStates, enhancerLevelConfigs),
      ...inactiveSavedOptions,
    ];
  }, [sourceStates, enhancerLevelConfigs, inactiveSavedOptions]);

  // Targets the user has enabled but never bound to a property. If persisted they
  // round-trip through the backend as `propertyPool=0, propertyId=0` rows that
  // contribute nothing to enhancement; the backend strips them on read
  // (ResourceProfileExtensions.StripInvalidEnhancerTargetOptions) but the user
  // sees a phantom "checked" target that does nothing. Block submission so the
  // user resolves the binding intent before we persist. Iterates every source
  // state, not just the rows currently visible — a stale unbound entry can live
  // in a group the user hasn't selected this session.
  const unboundCount = useMemo(() => {
    let count = 0;

    for (const [, state] of sourceStates) {
      if (state.enabled && !state.targetMapping) count++;
    }

    return count;
  }, [sourceStates]);

  const hasUnbound = unboundCount > 0;

  const autoBindAllUnbound = async () => {
    if (autoBinding || propertyCatalog !== undefined || !hasUnbound) return;
    setAutoBinding(true);
    try {
      const existingRes = await BApi.property.getPropertiesByPool(
        PropertyPool.Reserved | PropertyPool.Custom,
      );
      const existingList = (existingRes.data ?? []) as IProperty[];
      const byKey = new Map<string, IProperty>();

      for (const p of existingList) {
        byKey.set(`${p.name.trim().toLowerCase()}::${p.type}`, p);
      }

      const nextStates = new Map(sourceStates);
      const nextCache = new Map(propertyCache);

      // Group all enabled unbound states by (name, propertyType) so matching sources share one property.
      const unboundGroups = new Map<string, { name: string; type: number; keys: string[] }>();

      for (const [key, state] of nextStates) {
        if (!state.enabled || state.targetMapping || state.isDynamic) continue;
        const name = state.targetDescriptor?.name;
        const type = state.targetDescriptor?.propertyType;

        if (!name || type == null) continue;
        const groupKey = `${name.trim().toLowerCase()}::${type}`;
        const existingGroup = unboundGroups.get(groupKey);

        if (existingGroup) {
          existingGroup.keys.push(key);
        } else {
          unboundGroups.set(groupKey, { name, type, keys: [key] });
        }
      }

      for (const [groupKey, group] of unboundGroups) {
        let property = byKey.get(groupKey);

        if (!property) {
          const created = await BApi.customProperty.addCustomProperty({
            name: group.name,
            type: group.type as any,
          });

          if (!created.code && created.data) {
            property = created.data as unknown as IProperty;
            byKey.set(groupKey, property);
          }
        }
        if (!property) continue;
        nextCache.set(`${property.pool}:${property.id}`, property);
        for (const stateKey of group.keys) {
          const st = nextStates.get(stateKey);

          if (st) {
            nextStates.set(stateKey, {
              ...st,
              targetMapping: { pool: property.pool, id: property.id },
            });
          }
        }
      }

      setPropertyCache(nextCache);
      setSourceStates(nextStates);
    } finally {
      setAutoBinding(false);
    }
  };

  const handleSubmit = async () => {
    if (hasUnbound) return;
    const result = getCurrentOptions();
    const ok = await editor.save(result);

    if (ok !== false && runImmediately && result.length > 0) {
      onRunAfterSave?.();
    }
  };

  const handleValidate = () => {
    const currentOptions = getCurrentOptions();

    if (currentOptions.length === 0) {
      return;
    }
    createPortal(EnhancerValidationModal, {
      enhancerOptions: currentOptions,
    });
  };

  // Stats for select-all checkbox across all selected groups
  const groupStats = useMemo(() => {
    let total = 0;
    let enabled = 0;

    for (const [, state] of sourceStates) {
      if (selectedEnhancerIds.has(state.enhancerId)) {
        total++;
        if (state.enabled) enabled++;
      }
    }

    return { total, enabled };
  }, [selectedEnhancerIds, sourceStates]);

  const allSelected = groupStats.enabled === groupStats.total && groupStats.total > 0;
  const someSelected = groupStats.enabled > 0;

  const renderPropertyRow = (prop: PropertyRow) => {
    const hasEnabled = prop.sources.some((s) => s.enabled);
    const binding = getRowBinding(prop, sourceStates);
    const unbound = isRowEnabledButUnbound(prop, sourceStates);
    const boundProperty = binding ? propertyCache.get(`${binding.pool}:${binding.id}`) : undefined;

    return (
      <TableRow
        key={`${prop.propertyName}::${prop.propertyType}`}
        className={unbound ? "bg-warning-50" : hasEnabled ? "bg-success-50" : ""}
      >
        {/* Property name + type */}
        <TableCell>
          <div className="flex items-center gap-1 text-sm font-medium">
            <PropertyTypeIcon textVariant="tooltip" type={prop.propertyType} />
            <span className="truncate">{prop.propertyName}</span>
          </div>
        </TableCell>

        {/* Enhancer checkboxes */}
        <TableCell>
          <div className="flex items-center gap-2 flex-wrap">
            {prop.sources.map((source) => {
              const desc = descriptors.find((d) => d.id === source.enhancerId);
              const state = sourceStates.get(source.stateKey);
              const activeOptionsItems = source.targetDescriptor.optionsItems?.filter(
                (item) => item === EnhancerTargetOptionsItem.CoverSelectOrder,
              );
              const hasConfig = activeOptionsItems && activeOptionsItems.length > 0;

              return (
                <div key={source.stateKey} className="flex items-center gap-0.5">
                  <Checkbox
                    isSelected={source.enabled}
                    size="sm"
                    onValueChange={() => toggleSource(source.stateKey)}
                  >
                    <span className="text-xs">
                      {desc ? (
                        <span className="flex items-center gap-1">
                          <BriefEnhancer enhancer={desc} />
                        </span>
                      ) : (
                        source.enhancerName
                      )}
                    </span>
                  </Checkbox>
                  {hasConfig && source.enabled && (
                    <Popover
                      trigger={
                        <span className="flex items-center cursor-pointer text-default-400 hover:text-primary">
                          <AiOutlineSetting className="text-sm" />
                        </span>
                      }
                    >
                      <div className="p-2 flex flex-col gap-2">
                        {activeOptionsItems!.map((item) => {
                          if (item === EnhancerTargetOptionsItem.CoverSelectOrder) {
                            return (
                              <div key={item}>
                                <div className="text-xs text-default-500 mb-1">
                                  {t("enhancementConfig.coverSelectOrder")}
                                </div>
                                <RadioGroup
                                  orientation="horizontal"
                                  size="sm"
                                  value={state?.config?.coverSelectOrder?.toString()}
                                  onValueChange={(v) => {
                                    updateSourceConfig(source.stateKey, {
                                      coverSelectOrder: parseInt(v, 10) as number,
                                    });
                                  }}
                                >
                                  {Object.keys(CoverSelectOrder)
                                    .filter((x) => !Number.isNaN(parseInt(x, 10)))
                                    .map((x) => (
                                      <Radio key={x} value={x}>
                                        {t(
                                          `CoverSelectOrder.${CoverSelectOrder[parseInt(x, 10) as CoverSelectOrder]}`,
                                        )}
                                      </Radio>
                                    ))}
                                </RadioGroup>
                              </div>
                            );
                          }

                          return null;
                        })}
                      </div>
                    </Popover>
                  )}
                </div>
              );
            })}
          </div>
        </TableCell>

        {/* Bound property */}
        <TableCell>
          <div className="flex items-center gap-1">
            {propertyCatalog ? (
              <Select
                aria-label={t<string>("enhancer.options.selectProperty.action")}
                className="min-w-44"
                dataSource={propertyCatalog
                  .filter(
                    (property) =>
                      property.type === prop.propertyType &&
                      (property.pool === PropertyPool.Reserved ||
                        property.pool === PropertyPool.Custom),
                  )
                  .map((property) => ({
                    value: `${property.pool}:${property.id}`,
                    label: property.name,
                  }))}
                selectedKeys={binding ? [`${binding.pool}:${binding.id}`] : []}
                size="sm"
                onSelectionChange={(keys) => {
                  const key = [...keys][0];
                  const property = propertyCatalog.find(
                    (item) => `${item.pool}:${item.id}` === key,
                  );

                  if (property) bindPropertyToRow(prop, property);
                  else unbindPropertyFromRow(prop);
                }}
              />
            ) : (
              <PropertyMatcher
                isClearable
                matchedProperty={boundProperty}
                name={prop.propertyName}
                type={prop.propertyType}
                onValueChanged={(p) => {
                  if (p) {
                    bindPropertyToRow(prop, p);
                  } else {
                    unbindPropertyFromRow(prop);
                  }
                }}
              />
            )}
            {unbound && (
              <Tooltip content={t<string>("enhancementConfig.unboundWarning")}>
                <span className="flex items-center">
                  <AiOutlineWarning className="text-warning text-base flex-shrink-0" />
                </span>
              </Tooltip>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  };

  return (
    <Modal
      classNames={{ base: "max-w-[90vw] max-h-[90vh]" }}
      footer={
        <div className="flex flex-wrap justify-between items-center gap-3 w-full">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              color="secondary"
              isDisabled={propertyCatalog !== undefined}
              startContent={<ExperimentOutlined />}
              title={
                propertyCatalog ? t<string>("resourceProfile.execution.validateViaTask") : undefined
              }
              variant="flat"
              onPress={handleValidate}
            >
              {t<string>("enhancementConfig.validation.action")}
            </Button>
            {onRunAfterSave && (
              <Checkbox isSelected={runImmediately} size="sm" onValueChange={setRunImmediately}>
                <span className="text-xs text-default-600">
                  {t<string>("enhancementConfig.runImmediatelyAfterSave")}
                </span>
              </Checkbox>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              color="default"
              isDisabled={editor.saving || autoBinding}
              variant="light"
              onPress={editor.close}
            >
              {t<string>("common.action.cancel")}
            </Button>
            <Button
              color="primary"
              isDisabled={hasUnbound || autoBinding}
              isLoading={editor.saving}
              onPress={() => void handleSubmit()}
            >
              {t<string>("common.action.confirm")}
            </Button>
          </div>
        </div>
      }
      hideCloseButton={editor.saving}
      isDismissable={!editor.saving}
      isKeyboardDismissDisabled={editor.saving}
      size="7xl"
      title={t<string>("enhancementConfig.title")}
      visible={editor.visible}
      onClose={editor.close}
      onDestroyed={onDestroyed}
    >
      {editor.error && (
        <p className="rounded-lg bg-danger-50 p-3 text-sm text-danger" role="alert">
          {editor.error}
        </p>
      )}
      <div
        className={`flex flex-col ${editor.saving ? "pointer-events-none opacity-60" : ""}`}
        {...{ inert: editor.saving ? "" : undefined }}
        style={{ height: "70vh" }}
      >
        {/* ─── Intro tip ─── */}
        <div className="flex-shrink-0 text-sm text-default-500 pb-2">
          <p>{t("enhancementConfig.intro")}</p>
          <ol className="list-decimal list-inside mt-1 text-xs text-default-400 flex gap-4">
            <li>{t("enhancementConfig.introStep1")}</li>
            <li>{t("enhancementConfig.introStep2")}</li>
            <li>{t("enhancementConfig.introStep3")}</li>
          </ol>
        </div>

        {/* ─── Preserved inactive plugin enhancers ─── */}
        {inactiveSavedOptions.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-default-700">
            <AiOutlineWarning className="shrink-0 text-sm text-warning" />
            <span>{t("enhancementConfig.inactivePreservedHint")}</span>
            {inactiveSavedOptions.map((opt) => {
              const label = EnhancerId[opt.enhancerId as EnhancerId] ?? `#${opt.enhancerId}`;

              return (
                <Chip
                  key={opt.enhancerId}
                  color="warning"
                  size="sm"
                  variant="flat"
                  onClose={() =>
                    setInactiveSavedOptions((prev) =>
                      prev.filter((item) => item.enhancerId !== opt.enhancerId),
                    )
                  }
                >
                  {label} · {t("resourceProfile.enhancer.inactiveBadge")}
                </Chip>
              );
            })}
          </div>
        )}

        {/* ─── Fixed top: Group tags (multi-select) ─── */}
        <div className="flex-shrink-0 flex items-center gap-2 pb-2 flex-wrap">
          <span className="text-xs text-default-400 whitespace-nowrap">
            {t("enhancementConfig.selectResourceType")}
          </span>
          {visibleGroupOrder.map((group) => {
            const isSelected = selectedGroups.has(group);
            const count = getGroupEnabledCount(group, sourceStates);

            return (
              <Chip
                key={group}
                className="cursor-pointer select-none"
                color={isSelected ? "primary" : "default"}
                size="sm"
                variant={isSelected ? "solid" : "bordered"}
                onClick={() => toggleGroup(group)}
              >
                {t(`enhancementConfig.scenario.${group}`)}
                {count > 0 && ` (${count})`}
              </Chip>
            );
          })}
        </div>

        {/* ─── Select by enhancer ─── */}
        <div className="flex-shrink-0 flex items-center gap-2 pb-2 flex-wrap">
          <span className="text-xs text-default-400 whitespace-nowrap">
            {t("enhancementConfig.selectByEnhancer")}
          </span>
          {descriptors.map((enhancer) => {
            const isSelected = selectedEnhancers.has(enhancer.id);
            const count = getEnhancerEnabledCount(enhancer.id, sourceStates);

            return (
              <Chip
                key={enhancer.id}
                className="cursor-pointer select-none"
                color={isSelected ? "secondary" : "default"}
                size="sm"
                startContent={<EnhancerIcon id={enhancer.id} />}
                variant={isSelected ? "solid" : "bordered"}
                onClick={() => toggleEnhancer(enhancer.id)}
              >
                {enhancer.name}
                {count > 0 && ` (${count})`}
              </Chip>
            );
          })}
        </div>

        {/* ─── Scrollable middle: Property list ─── */}
        <div className="flex-1 overflow-y-auto pb-2 min-h-0">
          {hasSelection && currentProperties.length > 0 ? (
            <Table isCompact isHeaderSticky removeWrapper aria-label="Enhancement properties">
              <TableHeader>
                <TableColumn width="20%">{t("enhancementConfig.columnProperty")}</TableColumn>
                <TableColumn>
                  <div className="flex items-center gap-2">
                    {t("enhancementConfig.columnSources")}
                    <Checkbox
                      isIndeterminate={someSelected && !allSelected}
                      isSelected={allSelected}
                      size="sm"
                      onValueChange={(checked) => toggleAllInSelectedGroups(checked)}
                    >
                      <span className="text-xs text-default-400">
                        {t("enhancementConfig.selectAll")}
                      </span>
                    </Checkbox>
                    {someSelected && (
                      <Chip color="success" size="sm" variant="flat">
                        {groupStats.enabled}/{groupStats.total}
                      </Chip>
                    )}
                  </div>
                </TableColumn>
                <TableColumn width="15%">{t("enhancementConfig.columnBindProperty")}</TableColumn>
              </TableHeader>
              <TableBody>{currentProperties.map((prop) => renderPropertyRow(prop))}</TableBody>
            </Table>
          ) : !hasSelection ? (
            <div className="py-8 text-center text-sm text-default-400">
              {t("enhancementConfig.selectGroupFirst")}
            </div>
          ) : (
            <div className="py-8 text-center text-sm text-default-400">
              {t("enhancementConfig.noStaticProperties")}
            </div>
          )}
        </div>

        {/* ─── Fixed bottom: Enhancer configuration ─── */}
        <div className="flex-shrink-0 border-t border-default-200 pt-3">
          {dynamicEnhancers.length > 0 && (
            <div className="flex items-start gap-2 p-2.5 mb-2 bg-warning-50 rounded-lg text-sm">
              <AiOutlineInfoCircle className="text-warning mt-0.5 flex-shrink-0" />
              <div className="text-default-600">
                {t("enhancementConfig.dynamicHint", {
                  enhancers: dynamicEnhancers.map((e) => e.name).join(", "),
                })}
              </div>
            </div>
          )}

          <div className="text-xs font-medium text-default-500 mb-2">
            {t<string>("enhancementConfig.enhancerConfig")}
          </div>
          <div className="flex flex-wrap gap-2">
            {descriptors.map((enhancer) => {
              const needsCfg = enhancerNeedsConfig(enhancer, enhancerLevelConfigs.get(enhancer.id));
              let hasEnabled = false;

              for (const [, state] of sourceStates) {
                if (state.enhancerId === enhancer.id && state.enabled) {
                  hasEnabled = true;
                  break;
                }
              }

              return (
                <Card
                  key={enhancer.id}
                  className={`shadow-none border ${hasEnabled ? "border-primary-200" : "border-default-200"}`}
                >
                  <CardBody className="flex-row items-center gap-2 py-1.5 px-3">
                    <BriefEnhancer enhancer={enhancer} />
                    {needsCfg && (
                      <Chip
                        color="warning"
                        size="sm"
                        startContent={<AiOutlineWarning />}
                        variant="flat"
                      >
                        {t<string>("enhancementConfig.needsConfig")}
                      </Chip>
                    )}
                    {presentation(pluginForSlot(ProviderSlotKind.Enhancer, enhancer.id, plugins))
                      .editor === "multiSource" && (
                      <Tooltip content={t<string>("enhancementConfig.avSourcesButton")}>
                        <Button
                          isIconOnly
                          color="primary"
                          size="sm"
                          variant="light"
                          onPress={() => openAvSourcesConfig(enhancer)}
                        >
                          <AiOutlineCloudServer className="text-lg" />
                        </Button>
                      </Tooltip>
                    )}
                    <Button
                      isIconOnly
                      color="primary"
                      size="sm"
                      variant="light"
                      onPress={() => openEnhancerConfig(enhancer)}
                    >
                      <AiOutlineSetting className="text-lg" />
                    </Button>
                  </CardBody>
                </Card>
              );
            })}
          </div>
          {hasUnbound && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-danger">
              <div className="flex items-start gap-1.5">
                <AiOutlineWarning className="text-base flex-shrink-0 mt-0.5" />
                <span>
                  {t("enhancementConfig.unboundBlockHint", {
                    count: unboundCount,
                  })}
                </span>
              </div>
              {propertyCatalog === undefined && (
                <Button
                  color="primary"
                  isLoading={autoBinding}
                  size="sm"
                  variant="flat"
                  onPress={() => void autoBindAllUnbound()}
                >
                  {t("enhancementConfig.autoBindAll")}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

EnhancementConfigPanel.displayName = "EnhancementConfigPanel";

export default EnhancementConfigPanel;
