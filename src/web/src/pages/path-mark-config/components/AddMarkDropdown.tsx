"use client";

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlinePlus } from "react-icons/ai";

import { Button, Dropdown, DropdownTrigger, DropdownMenu, DropdownItem } from "@/components/bakaui";
import { PathMarkType } from "@/sdk/constants";
import {
  ResourceDescription,
  PropertyDescription,
  MediaLibraryDescription,
} from "@/components/Chips/Terms";

type Props = {
  onSelect: (markType: PathMarkType) => void;
};

const AddMarkDropdown = ({ onSelect }: Props) => {
  const { t } = useTranslation();

  const trigger = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<HTMLElement>();
  return (
    <Dropdown
      triggerRef={trigger}
      portalContainer={dialog}
      onOpenChange={(open) => {
        if (open)
          setDialog(trigger.current?.closest<HTMLElement>('dialog, [role="dialog"]') ?? undefined);
      }}
    >
      <DropdownTrigger>
        <Button
          className="bk-mark-add"
          color="primary"
          size="sm"
          variant="flat"
          startContent={<AiOutlinePlus aria-hidden />}
        >
          {t("pathMarkConfig.action.addMark")}
        </Button>
      </DropdownTrigger>
      <DropdownMenu
        aria-label={t("pathMarkConfig.action.addMark")}
        className="max-w-[600px]"
        onAction={(key) => onSelect(Number(key) as PathMarkType)}
      >
        <DropdownItem
          key={PathMarkType.Resource}
          className="text-success"
          description={<ResourceDescription />}
        >
          {t("common.label.resource")}
        </DropdownItem>
        <DropdownItem
          key={PathMarkType.Property}
          className="text-primary"
          description={<PropertyDescription />}
        >
          {t("common.label.property")}
        </DropdownItem>
        <DropdownItem
          key={PathMarkType.MediaLibrary}
          className="text-secondary"
          description={<MediaLibraryDescription />}
        >
          {t("common.label.mediaLibrary")}
        </DropdownItem>
      </DropdownMenu>
    </Dropdown>
  );
};

export default AddMarkDropdown;
