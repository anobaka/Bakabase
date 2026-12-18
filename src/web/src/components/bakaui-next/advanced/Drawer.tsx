import type { ReactNode } from "react";

import { useState } from "react";
import {
  Drawer as HeroDrawer,
  DrawerBody,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
} from "@heroui/react";

import { DialogPortal, useFloatHost } from "./overlay";

export interface DrawerProps {
  title: ReactNode;
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg" | "xl";
}

export function Drawer({
  isOpen,
  onClose,
  title,
  description,
  footer,
  children,
  size = "md",
}: DrawerProps) {
  const portal = useFloatHost();
  const [inside, setInside] = useState<HTMLDivElement | null>(null);

  if (!portal) return null;

  return (
    <HeroDrawer
      classNames={{
        base: "bk-drawer",
        header: "bk-drawer-header",
        body: "bk-drawer-body",
        footer: "bk-drawer-footer",
        closeButton: "bk-drawer-close",
      }}
      isOpen={isOpen}
      placement="right"
      portalContainer={portal}
      size={size}
      onClose={onClose}
    >
      <DrawerContent>
        <DrawerHeader>
          {title}
          {description && <span className="bk-drawer-description">{description}</span>}
        </DrawerHeader>
        <DialogPortal.Provider value={inside}>
          <DrawerBody>{children}</DrawerBody>
          {footer && <DrawerFooter>{footer}</DrawerFooter>}
        </DialogPortal.Provider>
        <div ref={setInside} className="bk-dialog-portal" />
      </DrawerContent>
    </HeroDrawer>
  );
}
