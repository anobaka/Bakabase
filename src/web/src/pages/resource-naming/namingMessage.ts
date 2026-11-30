import type { TFunction } from "i18next";

const noteKeys: Record<string, string> = {
  "No unique catalog match": "resourceNaming.note.ambiguous",
  "Multiple works need separation": "resourceNaming.note.multipleWorks",
  "Folder and contents identify different works": "resourceNaming.note.disagreement",
  "Catalog unavailable": "resourceNaming.note.unavailable",
  "Unassigned companion file or folder": "resourceNaming.note.companion",
};

export function namingMessage(message: string, t: TFunction): string {
  if (message === "resourceNaming.providersFailed") return t("resourceNaming.providersFailed");
  const code = /^(RN_[A-Z]+(?:_[A-Z]+)*)\b/.exec(message)?.[1];
  if (code)
    return t(`resourceNaming.note.${code}`, { defaultValue: code }) + message.slice(code.length);
  return noteKeys[message] ? t(noteKeys[message]) : message;
}
