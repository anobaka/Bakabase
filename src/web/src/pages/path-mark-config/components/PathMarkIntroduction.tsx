import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuBoxes,
  LuChevronDown,
  LuChevronRight,
  LuChevronUp,
  LuFileImage,
  LuFolder,
  LuLibrary,
  LuTags,
} from "react-icons/lu";

import { Button } from "@/components/bakaui";
import { PATH_MARK_FIRST_RUN_KEY } from "@/components/HelpCenter";

const exampleOpenKey = "pathMarkConfig.showExample";

function initialVisibility() {
  try {
    const choice = localStorage.getItem(exampleOpenKey);

    return choice === null ? !localStorage.getItem(PATH_MARK_FIRST_RUN_KEY) : choice === "true";
  } catch {
    return false;
  }
}

export default function PathMarkIntroduction({
  editing,
  example,
}: {
  editing: boolean;
  example?: "file" | "folder";
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(() => !!example || initialVisibility());
  const [perFile, setPerFile] = useState(example !== "folder");
  const id = useId();
  const open = visible && !editing;
  const author = t<string>("pathMarkIntro.author");
  const album = t<string>("pathMarkIntro.album");
  const files = [t<string>("pathMarkIntro.cover"), t<string>("pathMarkIntro.page")];
  const results = [
    {
      title: t("pathMarkGuide.resource"),
      icon: LuBoxes,
      tone: "bg-success-100 text-success-700",
      text: perFile
        ? t("pathMarkIntro.twoFiles", { files: files.join(t<string>("pathMarkIntro.separator")) })
        : t("pathMarkIntro.oneFolder", { album }),
    },
    {
      title: t("pathMarkGuide.property"),
      icon: LuTags,
      tone: "bg-primary-100 text-primary-700",
      text: t("pathMarkIntro.authorValue", { author }),
    },
    {
      title: t("pathMarkGuide.library"),
      icon: LuLibrary,
      tone: "bg-secondary-100 text-secondary-700",
      text: t("pathMarkIntro.libraryValue"),
    },
  ] as const;
  const toggle = () => {
    setVisible(!open);
    try {
      localStorage.setItem(exampleOpenKey, String(!open));
    } catch {
      // Storage is optional. The toggle still works for the current visit.
    }
  };

  return (
    <div className="shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <p className="min-w-56 flex-1 text-sm leading-5 text-default-600">
          {t("pathMarkIntro.instruction")}
        </p>
        <Button
          aria-controls={id}
          aria-expanded={open}
          className="h-7 min-w-0 shrink-0 px-2 text-xs"
          color="primary"
          endContent={open ? <LuChevronUp aria-hidden /> : <LuChevronDown aria-hidden />}
          isDisabled={editing}
          size="sm"
          variant="light"
          onPress={toggle}
        >
          {t(open ? "pathMarkIntro.hide" : "pathMarkIntro.show")}
        </Button>
      </div>
      {open && (
        <section
          aria-label={t<string>("pathMarkIntro.show")}
          className="mt-2 grid max-h-[32dvh] min-w-0 gap-3 overflow-auto rounded-xl border border-divider bg-default-50 p-3 lg:grid-cols-[minmax(250px,1fr)_3fr] lg:items-center"
          id={id}
        >
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-default-500">
                {t("pathMarkIntro.example")}
              </span>
              <div className="inline-flex gap-0.5 rounded-lg border border-divider bg-content1 p-0.5">
                {[true, false].map((mode) => (
                  <Button
                    key={String(mode)}
                    aria-pressed={perFile === mode}
                    className="h-6 min-w-0 rounded-md px-2 text-xs"
                    color={perFile === mode ? "primary" : "default"}
                    size="sm"
                    variant={perFile === mode ? "flat" : "light"}
                    onPress={() => setPerFile(mode)}
                  >
                    {t(mode ? "pathMarkIntro.perFile" : "pathMarkIntro.perFolder")}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1 text-xs text-default-600">
              <LuFolder aria-hidden className="text-warning-600" />
              <span>{author}</span>
              <LuChevronRight aria-hidden className="text-default-400" />
              <span
                className={
                  !perFile ? "rounded bg-success-100 px-1 font-medium text-success-700" : ""
                }
              >
                {album}
              </span>
            </div>
            <div className="ml-1.5 flex flex-wrap items-center gap-1.5 border-l border-divider pl-3">
              {files.map((file) => (
                <span
                  key={file}
                  className={
                    "inline-flex items-center gap-1 rounded px-1 text-xs " +
                    (perFile ? "bg-success-100 text-success-700" : "text-default-500")
                  }
                >
                  <LuFileImage aria-hidden />
                  {file}
                </span>
              ))}
            </div>
          </div>
          <div aria-live="polite" className="flex flex-col gap-2">
            <div className="grid gap-2 sm:grid-cols-3">
              {results.map(({ icon: Icon, tone, title, text }) => (
                <div
                  key={title}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-divider bg-content1 px-3 py-2 sm:block"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <span className={"rounded-md p-1 " + tone}>
                      <Icon aria-hidden />
                    </span>
                    {title}
                  </div>
                  <p className="text-xs leading-5 text-default-600 sm:mt-1">{text}</p>
                </div>
              ))}
            </div>
            <p className="text-xs leading-4 text-default-500">{t("pathMarkIntro.optional")}</p>
          </div>
        </section>
      )}
    </div>
  );
}
