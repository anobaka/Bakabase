import type { ReactNode } from "react";

import {
  Modal as HeroModal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../base";
import { useBakaUI } from "../provider";

import { DialogPortal } from "./overlay";

export interface ModalProps {
  isOpen: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  /** Resolve false to leave the dialog open for inline validation. Reject to show an error. */
  onConfirm?: () => Promise<boolean | void> | boolean | void;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmIntent?: "primary" | "danger";
  errorMessage?: string;
}

const copy = {
  cn: { cancel: "取消", close: "关闭", confirm: "确认", failed: "操作未完成，请重试。" },
  en: {
    cancel: "Cancel",
    close: "Close",
    confirm: "Confirm",
    failed: "Could not complete this action. Please try again.",
  },
};

export function Modal(props: ModalProps) {
  const { portal } = useBakaUI();

  // Each open has a distinct lifetime. An old save must never close a reopened dialog.
  return props.isOpen && portal ? <OpenModal {...props} portal={portal} /> : null;
}

function OpenModal({
  title,
  portal,
  children,
  onClose,
  onConfirm,
  confirmLabel,
  cancelLabel,
  confirmIntent = "primary",
  errorMessage,
}: ModalProps & { portal: HTMLElement }) {
  const { locale } = useBakaUI();
  const words = copy[locale];
  const [localPortal, setLocalPortal] = useState<HTMLDivElement | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(false);
  const busy = useRef(false);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  async function confirm() {
    if (busy.current || !onConfirm) return;
    busy.current = true;
    setFailed(false);
    setPending(true);
    let saved = false;

    try {
      saved = (await onConfirm()) !== false;
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
    if (saved && alive.current) onClose();
  }

  return (
    <HeroModal
      disableAnimation
      hideCloseButton
      isOpen
      classNames={{
        base: "bk-dialog",
        wrapper: "bk-dialog-wrap",
        backdrop: "bk-dialog-scrim",
        header: "bk-dialog-heading",
        body: "bk-dialog-body",
        footer: "bk-dialog-actions",
      }}
      isDismissable={!pending}
      isKeyboardDismissDisabled={pending}
      portalContainer={portal}
      scrollBehavior="inside"
      onClose={() => {
        if (!busy.current) onClose();
      }}
    >
      <ModalContent>
        <ModalHeader>{title}</ModalHeader>
        <ModalBody>
          <DialogPortal.Provider value={localPortal}>{children}</DialogPortal.Provider>
          {failed && (
            <span className="bk-dialog-error" role="alert">
              {errorMessage ?? words.failed}
            </span>
          )}
        </ModalBody>
        <ModalFooter>
          <Button intent="secondary" isDisabled={pending} onPress={onClose}>
            {cancelLabel ?? (onConfirm ? words.cancel : words.close)}
          </Button>
          {onConfirm && (
            <Button intent={confirmIntent} isLoading={pending} onPress={confirm}>
              {confirmLabel ?? words.confirm}
            </Button>
          )}
        </ModalFooter>
        <div ref={setLocalPortal} className="bk-dialog-portal" />
      </ModalContent>
    </HeroModal>
  );
}
