import { useTranslation } from "react-i18next";

import { scoreNumberSlots } from "./scoreNumberSlots";

import { NumberInput, Select } from "@/components/bakaui";
import { Input } from "@/components/bakaui-next";
import { PredicateMediaType, predicateMediaTypes } from "@/sdk/constants";

const COMPARISON_OPS: { value: number; label: string }[] = [
  { value: 1, label: "=" },
  { value: 2, label: "≠" },
  { value: 3, label: ">" },
  { value: 4, label: "<" },
  { value: 5, label: "≥" },
  { value: 6, label: "≤" },
];

interface Props {
  predicateId: string;
  parameters: any;
  onChange: (next: any) => void;
}

/**
 * Hand-written parameter forms per built-in predicate. Adding a new predicate
 * requires both a backend `IFilePredicate` impl and a case here. Parameter-less
 * predicates fall through to <c>null</c> so the host can render an empty slot.
 */
export const PredicateParametersEditor = ({ predicateId, parameters, onChange }: Props) => {
  const { t } = useTranslation();

  const set = (patch: any) => onChange({ ...(parameters ?? {}), ...patch });

  switch (predicateId) {
    case "MediaTypeFileCount":
    case "MediaTypeTotalSize": {
      const isCount = predicateId === "MediaTypeFileCount";
      const currentMediaType = parameters?.mediaType ?? PredicateMediaType.All;

      return (
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <Select
            className="w-40"
            dataSource={predicateMediaTypes.map((m) => ({
              value: String(m.value),
              label: t<string>(`healthScore.mediaType.${m.label}`),
            }))}
            label={t<string>("healthScore.label.parameters")}
            selectedKeys={[String(currentMediaType)]}
            onSelectionChange={(keys: any) => {
              const v = Array.from(keys)[0];

              if (v != null) set({ mediaType: Number(v) });
            }}
          />
          <Select
            className="w-24"
            dataSource={COMPARISON_OPS.map((o) => ({ value: String(o.value), label: o.label }))}
            label={t<string>("healthScore.label.operator")}
            selectedKeys={parameters?.operator ? [String(parameters.operator)] : []}
            onSelectionChange={(keys: any) => {
              const v = Array.from(keys)[0];

              if (v != null) set({ operator: Number(v) });
            }}
          />
          <NumberInput
            className="w-32"
            classNames={scoreNumberSlots}
            label={t<string>(isCount ? "common.label.count" : "healthScore.label.bytes")}
            value={isCount ? (parameters?.count ?? 0) : (parameters?.bytes ?? 0)}
            onValueChange={(v) => (isCount ? set({ count: Number(v) }) : set({ bytes: Number(v) }))}
          />
        </div>
      );
    }

    case "FileNamePatternCount": {
      return (
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <Input
            className="max-w-72 flex-1 basis-44"
            label={t<string>("common.label.regex")}
            value={parameters?.pattern ?? ""}
            onValueChange={(v) => set({ pattern: v })}
          />
          <Select
            className="w-24"
            dataSource={COMPARISON_OPS.map((o) => ({ value: String(o.value), label: o.label }))}
            label={t<string>("healthScore.label.operator")}
            selectedKeys={parameters?.operator ? [String(parameters.operator)] : []}
            onSelectionChange={(keys: any) => {
              const v = Array.from(keys)[0];

              if (v != null) set({ operator: Number(v) });
            }}
          />
          <NumberInput
            className="w-32"
            classNames={scoreNumberSlots}
            label={t<string>("common.label.count")}
            value={parameters?.count ?? 0}
            onValueChange={(v) => set({ count: Number(v) })}
          />
        </div>
      );
    }

    case "FileSizeOutOfRange": {
      return (
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <NumberInput
            className="w-40"
            classNames={scoreNumberSlots}
            label={t<string>("healthScore.label.minBytes")}
            value={parameters?.min ?? undefined}
            onValueChange={(v) => set({ min: v == null ? null : Number(v) })}
          />
          <NumberInput
            className="w-40"
            classNames={scoreNumberSlots}
            label={t<string>("healthScore.label.maxBytes")}
            value={parameters?.max ?? undefined}
            onValueChange={(v) => set({ max: v == null ? null : Number(v) })}
          />
        </div>
      );
    }

    case "HasCoverImage":
    case "RootDirectoryExists":
      return null;

    default:
      return (
        <Input
          className="max-w-72 flex-1 basis-44"
          label={t<string>("healthScore.label.parameters")}
          value={JSON.stringify(parameters ?? {})}
          onValueChange={(v) => {
            try {
              onChange(JSON.parse(v));
            } catch {
              /* ignore */
            }
          }}
        />
      );
  }
};
