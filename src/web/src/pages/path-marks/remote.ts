import type {
  BakabaseAbstractionsModelsDomainPathMark as PathMark,
  BakabaseServiceControllersManagedPathMarkPage as MarkPage,
  BakabaseServiceControllersManagedPathMarkStatus as MarkStatus,
} from "@/sdk/Api";
import type { ManagementSource } from "@/features/management/api";

import { ownerClient } from "@/features/management/api";
import { extractFederationErrorCode } from "@/core/federationErrors";

export function remoteErrorKey(error: unknown, fallback = "pathMarks.remote.loadError") {
  switch (extractFederationErrorCode(error)) {
    case "ManagementUpdateRequired":
      return "pathMarks.remote.updateRequired";
    case "PathMarkChanged":
      return "pathMarks.remote.changed";
    case "LibraryEpochChanged":
    case "ManagedSourceChanged":
      return "management.error.sourceRemoved";
    case "ManagementPairingRequired":
    case "ManagedSourceDenied":
      return "federation.error.ManagedSourceDenied";
    case "ManagedSourceUnavailable":
      return "federation.error.ManagedSourceUnavailable";
    default:
      return fallback;
  }
}

// Keep the full result private to this mounted device view. A failed page must not
// be mistaken for a complete (possibly empty) catalog.
export async function readRemoteMarks(owner: ManagementSource, signal: AbortSignal) {
  const request = ownerClient(owner);
  const marks: PathMark[] = [];
  const limit = 100;
  let afterId = 0;

  while (true) {
    signal.throwIfAborted();
    const { data } = await request<MarkPage>(
      "pathMarks",
      { query: { afterId: [String(afterId)], limit: [String(limit)] } },
      signal,
    );

    signal.throwIfAborted();
    if (
      !data ||
      data.libraryEpoch !== owner.libraryEpoch ||
      !Array.isArray(data.marks) ||
      data.marks.length > limit
    )
      throw new Error("Invalid path mark page");
    let lastId = afterId;

    for (const mark of data.marks) {
      if (
        !Number.isSafeInteger(mark?.id) ||
        mark.id <= lastId ||
        typeof mark.path !== "string" ||
        !mark.path ||
        typeof mark.configJson !== "string"
      )
        throw new Error("Invalid path mark");
      lastId = mark.id;
      marks.push(mark);
    }

    const next = data.nextAfterId;

    if (next == null) return marks;
    // Deletions during enrichment can leave gaps between the last row and the cursor.
    if (!Number.isSafeInteger(next) || next <= afterId || next < lastId)
      throw new Error("Invalid path mark cursor");
    afterId = next;
  }
}

export async function checkRemotePath(
  owner: ManagementSource,
  mark: PathMark,
  signal: AbortSignal,
) {
  const { data } = await ownerClient(owner)<MarkStatus>("pathMarkStatus", { id: mark.id }, signal);

  if (
    !data ||
    data.libraryEpoch !== owner.libraryEpoch ||
    data.id !== mark.id ||
    data.path !== mark.path
  )
    return "pathMarks.remote.changed";
  if (typeof data.exists !== "boolean") return "pathMarks.remote.unchecked";

  return data.exists ? "pathMarks.remote.exists" : "pathMarks.remote.missing";
}
