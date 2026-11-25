// Safety nets against one side looking empty (PS-08). Pure, so both are
// tested without Obsidian.
//
// A remote folder that was deleted or moved on the box, a disk restored
// empty, or a vault whose files the OS has not downloaded yet all read as
// "every file was deleted over there" — and a sync would then delete every
// file on this side (to the trash, but all of them). So:
//   1. a remote folder that did not exist before this sync starts a new base
//      (everything is compared again, uploaded or downloaded, never deleted);
//   2. a sync that would delete more than MASS_DELETE_MIN files AND more than
//      MASS_DELETE_SHARE of what was synced last time deletes nothing, says
//      so, and waits for "Allow once" in the settings.

export const MASS_DELETE_MIN = 20;
export const MASS_DELETE_SHARE = 0.3;

export type DeleteKind = "delLocal" | "delRemote";

/** Whether `deletions` out of `baseCount` previously synced files is too many to do unasked. */
export function tooManyDeletions(deletions: number, baseCount: number): boolean {
  return deletions > MASS_DELETE_MIN && deletions > baseCount * MASS_DELETE_SHARE;
}

/**
 * Drops the delete actions when there are too many and they were not allowed
 * once. Returns the actions to run and how many deletions were held back.
 */
export function holdMassDeletes<A extends { kind: string }>(
  actions: A[],
  baseCount: number,
  allowOnce: boolean,
): { run: A[]; held: number } {
  const isDelete = (a: A) => a.kind === "delLocal" || a.kind === "delRemote";
  const dels = actions.filter(isDelete).length;
  if (allowOnce || !tooManyDeletions(dels, baseCount)) return { run: actions, held: 0 };
  return { run: actions.filter((a) => !isDelete(a)), held: dels };
}

/** Error with an HTTP status, as the SDK throws. */
function statusOf(e: unknown): number | undefined {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === "number" ? s : undefined;
}

/**
 * Whether the remote folder exists: true, false (the box said 404), or null
 * when the answer was something else (then nothing is reset; the deletion
 * limit still applies).
 */
export async function remoteFolderExists(list: (path: string) => Promise<unknown>, root: string): Promise<boolean | null> {
  try {
    await list(root);
    return true;
  } catch (e) {
    return statusOf(e) === 404 ? false : null;
  }
}
