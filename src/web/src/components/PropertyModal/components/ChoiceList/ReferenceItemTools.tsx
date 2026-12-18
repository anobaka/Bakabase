import type { ButtonHTMLAttributes } from "react";

import { useTranslation } from "react-i18next";
import { DeleteOutlined, EyeInvisibleOutlined, EyeOutlined } from "@ant-design/icons";
import { MdOutlineDragIndicator } from "react-icons/md";

import ReferenceValueUsage from "../ReferenceValueUsage";

import { ColorPicker, Modal, toast } from "@/components/bakaui";
import { Button } from "@/components/bakaui-next";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { buildColorValueString } from "@/components/bakaui/components/ColorPicker";
import colors from "@/components/bakaui/colors";

export function ReferenceDragHandle(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  const { t } = useTranslation();

  return (
    <button
      aria-label={t("property.referenceEditor.drag")}
      title={t("property.referenceEditor.drag")}
      {...props}
      className="flex h-8 w-7 shrink-0 touch-none items-center justify-center rounded-md text-default-400 transition-colors hover:bg-default-200 hover:text-default-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus active:cursor-grabbing"
      style={{ cursor: "grab", ...props.style }}
      type="button"
    >
      <MdOutlineDragIndicator aria-hidden className="text-lg" />
    </button>
  );
}

export function ReferenceColor({
  color,
  onChange,
}: {
  color?: string;
  onChange: (color: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <ColorPicker
      color={color ?? colors.color}
      trigger={
        <button
          aria-label={t("property.referenceEditor.color")}
          className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-default-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          title={t("property.referenceEditor.color")}
          type="button"
        >
          <span
            className="h-4 w-4 rounded-md shadow-sm"
            style={{ backgroundColor: color ?? colors.color }}
          />
        </button>
      }
      onChange={(next) => onChange(buildColorValueString(next))}
    />
  );
}

export function ReferenceItemActions({
  value,
  label,
  hidden,
  onToggleHidden,
  onRemove,
  checkUsage,
}: {
  value: string;
  label?: string;
  hidden?: boolean;
  onToggleHidden: () => void;
  onRemove: () => void;
  checkUsage?: (value: string) => Promise<number>;
}) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const visibilityLabel = t(
    hidden ? "property.referenceEditor.show" : "property.referenceEditor.hide",
  );

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <ReferenceValueUsage label={label} value={value} />
      <Button
        iconOnly
        aria-label={visibilityLabel}
        aria-pressed={!!hidden}
        className={hidden ? "!text-[var(--bk-warning)]" : "!text-[var(--bk-muted)]"}
        intent="ghost"
        size="sm"
        title={visibilityLabel}
        onPress={onToggleHidden}
      >
        {hidden ? <EyeInvisibleOutlined /> : <EyeOutlined />}
      </Button>
      <Button
        iconOnly
        aria-label={t("property.referenceEditor.delete")}
        className="!text-[var(--bk-danger)]"
        intent="ghost"
        size="sm"
        title={t("property.referenceEditor.delete")}
        onPress={async () => {
          let count: number;

          try {
            count = checkUsage ? await checkUsage(value) : 0;
          } catch {
            toast.danger(t("property.referenceEditor.usageCheckFailed"));

            return;
          }

          if (count > 0) {
            createPortal(Modal, {
              defaultVisible: true,
              useNextActions: true,
              okProps: { color: "danger", children: t("common.action.delete") },
              size: "sm",
              title: t("property.referenceEditor.deleteReferencedTitle", { count }),
              children: t("property.referenceEditor.deleteReferencedDescription"),
              onOk: onRemove,
            });
          } else {
            onRemove();
          }
        }}
      >
        <DeleteOutlined />
      </Button>
    </div>
  );
}
