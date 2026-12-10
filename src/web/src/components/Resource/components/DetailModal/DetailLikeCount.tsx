import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuThumbsUp } from "react-icons/lu";

import { Button, Popover, toast } from "@/components/bakaui";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";

export default function DetailLikeCount({
  id,
  count,
  onCountChange,
  className,
}: {
  id: number;
  count: number;
  onCountChange: (count: number) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const owner = useResourceOwner();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const clearClose = () => clearTimeout(closeTimer.current);
  useEffect(() => clearClose, []);

  // Keep the action reachable as the pointer crosses from the number to the popover.
  const hoverProps = {
    onPointerEnter: (event: React.PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearClose();
      setOpen(true);
    },
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearClose();
      closeTimer.current = setTimeout(() => setOpen(false), 300);
    },
  };
  const reset = async () => {
    setSaving(true);
    try {
      const response = await api.resource.resetResourceLikeCount(id);
      if (!response.code && response.data != null) {
        onCountChange(response.data);
        setOpen(false);
      }
    } catch (error) {
      toast.danger(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={className ?? "flex justify-center"}>
      <Popover
        isNonModal
        showArrow
        placement="top"
        visible={open}
        onVisibleChange={setOpen}
        trigger={
          <Button
            {...hoverProps}
            size="sm"
            startContent={<LuThumbsUp aria-hidden className="text-sm text-warning" />}
            variant="light"
          >
            {t("resource.detail.likes", { count })}
          </Button>
        }
      >
        <div {...hoverProps} className="p-1">
          <Button
            color="danger"
            size="sm"
            variant="light"
            isDisabled={count === 0 || (!!owner && !owner.isLocal && !owner.available)}
            isLoading={saving}
            onPress={reset}
          >
            {t("resource.detail.resetLikes")}
          </Button>
        </div>
      </Popover>
    </div>
  );
}
