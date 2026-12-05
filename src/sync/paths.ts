// Which vault paths sync may touch.
//
// The remote listing comes from the box, and anything that can write to the
// synced folder there (another device's session, a share link with write
// access, a compromised box) decides its names. Obsidian keeps plugin code
// under the config folder (`.obsidian/plugins/<id>/main.js`) and runs it with
// Node's rights on desktop, so a downloaded `.obsidian/...` file is code
// execution on this computer. Sync therefore only ever handles ordinary,
// visible vault paths: no hidden segment (which also covers `.obsidian`,
// `.git`, `.trash`), no `.`/`..`, no absolute path, no backslash or control
// character. The local side already lists only visible files
// (`vault.getFiles()`), so this changes nothing for normal notes.

/** True when `rel` (vault-relative, "/"-separated) is a path sync may read or write. */
export function syncableRel(rel: string, configDir = ".obsidian"): boolean {
  if (!rel || rel.length > 1024 || rel.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(rel)) return false;
  const segs = rel.split("/");
  for (const s of segs) if (s === "" || s === "." || s === ".." || s.startsWith(".")) return false;
  return segs[0] !== configDir;
}

/** Throws unless `rel` is syncable — the last check before a local write. */
export function assertSyncableRel(rel: string, configDir = ".obsidian"): void {
  if (!syncableRel(rel, configDir)) throw new Error(`refusing to write outside the synced notes: ${JSON.stringify(rel)}`);
}
