import { useEffect, useRef, useState } from "react";

import { useResourceSettingsFeedback } from "./resourceSettingsState";
import { allCssVariableDefinitions } from "@/cons/uiStyleVariables";
import BApi from "@/sdk/BApi";
import { useUiStyleOptionsStore } from "@/stores/options";

const definition = allCssVariableDefinitions.find(d => d.name === "--resource-cover-property-font-size")!;
// The API replaces the override dictionary. Finish earlier writes before reading it for a new edit.
let pendingSave = Promise.resolve();

function pointSize(value?: string) {
  const parsed = parseFloat(value ?? definition.defaultValue);
  return Number.isFinite(parsed) ? Math.min(definition.max, Math.max(definition.min, parsed)) : parseFloat(definition.defaultValue);
}

export default function useCardPropertyFont() {
  const track = useResourceSettingsFeedback();
  const stored = useUiStyleOptionsStore(s => s.data?.cssVariableOverwrites?.[definition.name]);
  const [draft, setDraft] = useState<number>();
  const edit = useRef(0);

  useEffect(() => {
    if (draft === undefined) return;
    const style = document.documentElement.style;
    style.setProperty(definition.name, `${draft}${definition.unit}`);
    return () => {
      const current = useUiStyleOptionsStore.getState().data?.cssVariableOverwrites?.[definition.name];
      style.setProperty(definition.name, current ?? definition.defaultValue);
    };
  }, [draft]);

  const change = (value: number | number[]) => {
    edit.current++;
    setDraft(Array.isArray(value) ? value[0] : value);
  };

  const commit = (value: number | number[]) => {
    const size = Array.isArray(value) ? value[0] : value;
    const sequence = ++edit.current;
    setDraft(size);
    const save = pendingSave.then(async () => {
      const store = useUiStyleOptionsStore.getState();
      let overrides = store.data?.cssVariableOverwrites;
      if (!store.initialized) {
        const response = await BApi.options.getUiStyleOptions();
        if (response.code || !response.data) throw new Error(response.message);
        // A pushed update can arrive while the initial read is in flight.
        const latest = useUiStyleOptionsStore.getState();
        if (!latest.initialized) latest.update(response.data);
        overrides = useUiStyleOptionsStore.getState().data.cssVariableOverwrites;
      }
      const cssValue = `${size}${definition.unit}`;
      const cssVariableOverwrites = { ...overrides, [definition.name]: cssValue };
      const response = await BApi.options.patchUiStyleOptions({ cssVariableOverwrites });
      if (response.code) throw new Error(response.message);
      store.update({ cssVariableOverwrites: {
        ...overrides, ...useUiStyleOptionsStore.getState().data?.cssVariableOverwrites, [definition.name]: cssValue,
      } });
    });
    pendingSave = save.catch(() => {});
    void track(save).catch(() => {}).finally(() => {
      if (edit.current === sequence) setDraft(undefined);
    });
  };

  return { size: draft ?? pointSize(stored), definition, change, commit };
}
