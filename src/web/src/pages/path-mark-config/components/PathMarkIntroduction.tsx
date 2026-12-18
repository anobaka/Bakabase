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

import { Button } from "@/components/bakaui-next/base";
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
      tone: "resource",
      text: perFile
        ? t("pathMarkIntro.twoFiles", { files: files.join(t<string>("pathMarkIntro.separator")) })
        : t("pathMarkIntro.oneFolder", { album }),
    },
    {
      title: t("pathMarkGuide.property"),
      icon: LuTags,
      tone: "property",
      text: t("pathMarkIntro.authorValue", { author }),
    },
    {
      title: t("pathMarkGuide.library"),
      icon: LuLibrary,
      tone: "library",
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
    <div className="bk-library-intro shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <p className="min-w-56 flex-1 text-sm leading-5 text-default-600">
          {t("pathMarkIntro.instruction")}
        </p>
        <Button
          aria-controls={id}
          aria-expanded={open}
          className="bk-example-toggle"
          intent="ghost"
          isDisabled={editing}
          size="sm"
          onPress={toggle}
        >
          {t(open ? "pathMarkIntro.hide" : "pathMarkIntro.show")}
          {open ? <LuChevronUp aria-hidden /> : <LuChevronDown aria-hidden />}
        </Button>
      </div>
      {open && (
        <section
          aria-label={t<string>("pathMarkIntro.show")}
          className="bk-library-guide mt-2 grid max-h-[32dvh] min-w-0 gap-3 overflow-auto rounded-xl border border-divider bg-default-50 p-3 lg:grid-cols-[minmax(250px,1fr)_3fr] lg:items-center"
          id={id}
        >
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-default-500">
                {t("pathMarkIntro.example")}
              </span>
              <div className="bk-example-modes">
                {[true, false].map((mode) => (
                  <Button
                    key={String(mode)}
                    aria-pressed={perFile === mode}
                    intent="ghost"
                    size="sm"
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
              <span className={!perFile ? "bk-example-match rounded px-1 font-medium" : ""}>
                {album}
              </span>
            </div>
            <div className="ml-1.5 flex flex-wrap items-center gap-1.5 border-l border-divider pl-3">
              {files.map((file) => (
                <span
                  key={file}
                  className={
                    "inline-flex items-center gap-1 rounded px-1 text-xs " +
                    (perFile ? "bk-example-match" : "text-default-500")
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
                  className="bk-guide-step flex flex-wrap items-center gap-2 sm:block"
                  data-mark-kind={tone}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <span className="bk-guide-icon">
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
