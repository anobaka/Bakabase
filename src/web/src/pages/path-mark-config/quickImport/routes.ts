type ImportLocation = {
  path?: string;
  libraryId?: number;
  markId?: number;
  libraryMarkId?: number;
};

export function quickImportPath({ path, libraryId, markId, libraryMarkId }: ImportLocation = {}) {
  const query = new URLSearchParams({ quick: "1" });

  if (path) query.set("path", path);
  if (libraryId) query.set("libraryId", String(libraryId));
  if (markId) query.set("markId", String(markId));
  if (libraryMarkId) query.set("libraryMarkId", String(libraryMarkId));

  return `/path-mark-config?${query}`;
}

export function fullPathMarkEditor(path?: string, markId?: number) {
  const query = new URLSearchParams();

  if (path) query.set("path", path);
  if (markId) query.set("editMark", String(markId));

  return query.size ? `/path-mark-config?${query}` : "/path-mark-config";
}

export function positiveId(value: string | null): number | undefined {
  if (!value || !/^[1-9]\d*$/.test(value)) return;
  const id = Number(value);

  return Number.isSafeInteger(id) && id <= 2147483647 ? id : undefined;
}
