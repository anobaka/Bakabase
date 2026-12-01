import {
  loadManagedPathMappingTarget,
  type ManagedPathMappingTarget,
} from "@/features/federation/managedPathMappingTarget";

const pending = new Map<string, Promise<boolean>>();

/** A missing mapping can be skipped without a launch request. If the read fails,
 * the desktop launcher remains authoritative about what it can actually open. */
export async function checkPlaybackMapping(target: ManagedPathMappingTarget, path: string) {
  const key = JSON.stringify([target.kind, target.serverId]);
  let lookup = pending.get(key);
  if (!lookup) {
    lookup = loadManagedPathMappingTarget(target, AbortSignal.timeout(3000))
      .then(
        (snapshot) => snapshot.pathMappings.length > 0,
        () => true,
      )
      .finally(() => pending.delete(key));
    pending.set(key, lookup);
  }
  if (!(await lookup)) {
    throw Object.assign(new Error("No path mapping"), {
      reason: "PlaybackPathNotMapped",
      serverPath: path,
    });
  }
}
