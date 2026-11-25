// PS-08: one side looking empty never deletes the other side wholesale.
import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { holdMassDeletes, remoteFolderExists, tooManyDeletions } from "../src/sync/guard.js";
import { TFile } from "./obsidian-stub.js";

if (!(globalThis as { crypto?: unknown }).crypto) {
  (globalThis as { crypto?: unknown }).crypto = webcrypto;
}

describe("deletion limit", () => {
  it("allows a few deletions and a small share", () => {
    expect(tooManyDeletions(20, 0)).toBe(false);
    expect(tooManyDeletions(25, 100)).toBe(false);
    expect(tooManyDeletions(31, 100)).toBe(true);
  });
  it("drops only the deletions, unless allowed once", () => {
    const acts = [
      ...Array.from({ length: 30 }, (_, i) => ({ kind: "delLocal", rel: `d${i}` })),
      { kind: "upload", rel: "u" },
    ];
    expect(holdMassDeletes(acts, 40, false)).toMatchObject({ held: 30 });
    expect(holdMassDeletes(acts, 40, false).run).toEqual([{ kind: "upload", rel: "u" }]);
    expect(holdMassDeletes(acts, 40, true)).toMatchObject({ held: 0, run: acts });
  });
  it("tells a missing folder (404) from other failures", async () => {
    const fail = (status: number) => async () => {
      throw Object.assign(new Error("x"), { status });
    };
    expect(await remoteFolderExists(async () => ({}), "/r")).toBe(true);
    expect(await remoteFolderExists(fail(404), "/r")).toBe(false);
    expect(await remoteFolderExists(fail(500), "/r")).toBe(null);
  });
});

// A vault of N notes, all synced before (in the base), against a fake box.
function harness(n: number, remoteHas: (i: number) => boolean, rootExists = true) {
  const root = "/Apps/Obsidian Sync/Vault";
  const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  const notes = Array.from({ length: n }, (_, i) => `notes/n${i}.md`);
  const trashed: string[] = [];
  const removed: string[] = [];
  const uploaded: string[] = [];
  const notices: string[] = [];
  const settings = {
    remoteRoot: root,
    baseRoot: root,
    base: Object.fromEntries(notes.map((r) => [r, { hash: "same", mtime: 1 }])) as Record<string, { hash: string; mtime: number }>,
    lastSync: 0,
    heldDeletes: 0,
    allowDeletesOnce: false,
  };
  const files = notes.map((p) => new TFile(p, { mtime: 1 }));
  const vault = {
    configDir: ".obsidian",
    getName: () => "Vault",
    getFiles: () => files,
    getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
    createFolder: async () => {},
    trash: async (f: { path: string }) => {
      trashed.push(f.path);
    },
    adapter: { exists: async () => true, readBinary: async () => enc("x"), writeBinary: async () => {} },
  };
  const client = {
    drive: {
      list: async () => {
        if (!rootExists) throw Object.assign(new Error("not found"), { status: 404 });
        return { entries: [] };
      },
      ensureDir: async () => {},
      async *listAll() {
        if (!rootExists) return;
        for (let i = 0; i < n; i++) if (remoteHas(i)) yield { path: `${root}/${notes[i]}`, isDir: false, hash: "same" };
      },
      download: async () => enc("x"),
      upload: async (p: string) => {
        uploaded.push(p);
      },
      remove: async (p: string) => {
        removed.push(p);
      },
    },
  };
  const plugin = {
    app: { vault },
    settings,
    connection: () => ({ appFolder: "/Apps/Obsidian Sync" }),
    getClient: () => client,
    remoteRoot: () => root,
    saveSettings: async () => {},
  };
  return { plugin, settings, trashed, removed, uploaded, notices };
}

describe("sync against a box whose folder emptied", () => {
  it("a removed remote folder: nothing deleted here, everything uploaded again", async () => {
    const { SyncEngine } = await import("../src/sync/engine.js");
    const h = harness(50, () => false, false);
    const res = await new SyncEngine(h.plugin as never).run();
    expect(res).toMatchObject({ deletedLocal: 0, uploaded: 50, errors: 0 });
    expect(h.trashed).toEqual([]);
  });

  it("half the remote files gone: nothing deleted, held back for 'Allow once'", async () => {
    const { SyncEngine } = await import("../src/sync/engine.js");
    const h = harness(60, (i) => i % 2 === 0);
    const engine = new SyncEngine(h.plugin as never);
    const res = await engine.run();
    expect(res).toMatchObject({ deletedLocal: 0, errors: 0 });
    expect(h.trashed).toEqual([]);
    expect(h.settings.heldDeletes).toBe(30);
    // Allowed once: the next sync deletes them, and the switch is spent.
    h.settings.allowDeletesOnce = true;
    const again = await engine.run();
    expect(again!.deletedLocal).toBe(30);
    expect(h.settings.allowDeletesOnce).toBe(false);
    expect(h.settings.heldDeletes).toBe(0);
  });

  it("a few deletions still happen as before", async () => {
    const { SyncEngine } = await import("../src/sync/engine.js");
    const h = harness(60, (i) => i >= 5);
    const res = await new SyncEngine(h.plugin as never).run();
    expect(res!.deletedLocal).toBe(5);
    expect(h.settings.heldDeletes).toBe(0);
  });
});
