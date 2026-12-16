import type { SavedSet, SourceRule } from "./model";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LuStar, LuTrash2 } from "react-icons/lu";

import { readSets, snapshot } from "./model";
import { currentLibrary } from "./useCopyPreview";

import { Button, Input, Modal, toast } from "@/components/bakaui";

type Props = {
  libraryKey: string;
  sets: SavedSet[];
  using?: SavedSet;
  disabled: boolean;
  onLoad: (set?: SavedSet) => void;
  onChange: (sets: SavedSet[]) => void;
};

export function SavedSets({ libraryKey, sets, using, disabled, onLoad, onChange }: Props) {
  const { t } = useTranslation();
  const [remove, setRemove] = useState<SavedSet>();

  if (!sets.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1.5 text-xs text-default-600">
        <LuStar className="text-warning-600" />
        {t("pathMarkCopy.sets")}
      </span>
      {sets.map((set) => (
        <div key={set.name} className="inline-flex max-w-full items-center">
          <Button
            aria-pressed={using?.name === set.name}
            className="min-w-0"
            color="primary"
            isDisabled={disabled}
            size="sm"
            title={set.name}
            variant={using?.name === set.name ? "solid" : "flat"}
            onPress={() => onLoad(set)}
          >
            <span className="truncate">{set.name}</span>
          </Button>
          <Button
            isIconOnly
            aria-label={t<string>("pathMarkCopy.deleteSet", { name: set.name })}
            className="text-default-500"
            isDisabled={disabled}
            size="sm"
            variant="light"
            onPress={() => setRemove(set)}
          >
            <LuTrash2 />
          </Button>
        </div>
      ))}
      {remove && (
        <Modal
          defaultVisible
          keepOpenOnFalse
          footer={{
            actions: ["cancel", "ok"],
            okProps: { color: "danger", children: t("common.action.delete") },
          }}
          title={t("pathMarkCopy.deleteSet", { name: remove.name })}
          onClose={() => setRemove(undefined)}
          onOk={async () => {
            try {
              if ((await currentLibrary()) !== libraryKey) throw new Error();
              const next = readSets(libraryKey).filter((s) => s.name !== remove.name);

              localStorage.setItem(libraryKey, JSON.stringify(next));
              if (using?.name === remove.name) onLoad(undefined);
              onChange(next);
            } catch {
              toast.danger(t("pathMarkCopy.setsError"));

              return false;
            }
          }}
        >
          {t("pathMarkCopy.deleteSetHint")}
        </Modal>
      )}
    </div>
  );
}

export function SaveSet({
  libraryKey,
  rules,
  onChange,
}: {
  libraryKey: string;
  rules: SourceRule[];
  onChange: (sets: SavedSet[]) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        color="default"
        size="sm"
        startContent={<LuStar />}
        variant="light"
        onPress={() => setOpen(true)}
      >
        {t("pathMarkCopy.saveSet")}
      </Button>
      {open && (
        <Modal
          defaultVisible
          keepOpenOnFalse
          footer={{
            actions: ["cancel", "ok"],
            okProps: { isDisabled: !name.trim(), children: t("common.action.save") },
          }}
          title={t("pathMarkCopy.saveSet")}
          onClose={() => setOpen(false)}
          onOk={async () => {
            try {
              if ((await currentLibrary()) !== libraryKey) throw new Error();
              const sets = readSets(libraryKey);

              if (sets.some((set) => set.name === name.trim())) {
                toast.warning(t("pathMarkCopy.nameTaken"));

                return false;
              }
              const next = [...sets, { name: name.trim(), rules: rules.map(snapshot) }];

              localStorage.setItem(libraryKey, JSON.stringify(next));
              onChange(next);
              setName("");
              toast.success(t("pathMarkCopy.saved"));
            } catch {
              toast.danger(t("pathMarkCopy.setsError"));

              return false;
            }
          }}
        >
          <Input
            isRequired
            label={t<string>("pathMarkCopy.setName")}
            maxLength={100}
            value={name}
            onValueChange={setName}
          />
          <p className="text-sm text-default-600">
            {t("pathMarkCopy.setHint", { count: rules.length })}
          </p>
        </Modal>
      )}
    </>
  );
}
