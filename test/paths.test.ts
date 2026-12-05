// PS-03: sync only ever writes ordinary, visible vault paths — never the
// config folder (plugin code), never a hidden folder, never outside the vault.
import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assertSyncableRel, syncableRel } from "../src/sync/paths.js";

if (!(globalThis as { crypto?: unknown }).crypto) {
  (globalThis as { crypto?: unknown }).crypto = webcrypto;
}

describe("syncableRel", () => {
  it.each([
    ".obsidian/x",
    ".obsidian/plugins/plum-sync/main.js",
    ".obsidian/community-plugins.json",
    "a/.git/config",
    ".git/config",
    ".trash/old.md",
    "../x",
    "a/../../x",
    "a/./b",
    "/abs",
    "a\\b",
    "a//b",
    "a/",
    "",
    "nul\u0000x",
    "line\nbreak.md",
    "x".repeat(1025),
  ])("refuses %j", (rel) => {
    expect(syncableRel(rel)).toBe(false);
    expect(() => assertSyncableRel(rel)).toThrow();
  });

  it.each(["노트/2026 계획.md", "Daily (old)/2026-11-25.md", "a/b/c/d.png", "README.md", "notes/v1.2.md"])(
    "accepts %j",
    (rel) => {
      expect(syncableRel(rel)).toBe(true);
      expect(() => assertSyncableRel(rel)).not.toThrow();
    },
  );

  it("refuses a custom config folder", () => {
    expect(syncableRel("myconf/plugins/x/main.js", "myconf")).toBe(false);
    expect(syncableRel("myconf/plugins/x/main.js")).toBe(true);
  });
});

describe("sync with a box that lists hidden files", () => {
  it("neither downloads nor deletes .obsidian/ or ../ entries, and still syncs notes", async () => {
    const { SyncEngine } = await import("../src/sync/engine.js");
    const { TFile } = await import("./obsidian-stub.js");
    const root = "/Apps/Obsidian Sync/Vault";
    const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
    const remoteFiles = new Map<string, ArrayBuffer>([
      [`${root}/.obsidian/plugins/plum-sync/main.js`, enc("evil()")],
      [`${root}/.obsidian/community-plugins.json`, enc("[]")],
      [`${root}/a/.git/config`, enc("[core]")],
      [`${root}/../escape.md`, enc("x")],
      [`${root}/notes/hello.md`, enc("hello")],
    ]);
    const written: string[] = [];
    const removed: string[] = [];
    const localFiles = [new TFile("mine.md", { mtime: 1 })];
    const vault = {
      configDir: ".obsidian",
      getName: () => "Vault",
      getFiles: () => localFiles,
      getAbstractFileByPath: () => null,
      createFolder: async () => {},
      trash: async () => {},
      adapter: {
        exists: async () => true,
        readBinary: async () => enc("mine"),
        writeBinary: async (rel: string) => {
          written.push(rel);
        },
      },
    };
    const client = {
      drive: {
        ensureDir: async () => {},
        async *listAll() {
          for (const path of remoteFiles.keys()) yield { path, isDir: false, hash: "h-" + path };
        },
        download: async (p: string) => remoteFiles.get(p)!,
        upload: async () => {},
        remove: async (p: string) => {
          removed.push(p);
        },
      },
    };
    const settings = {
      remoteRoot: root,
      base: {
        // Pretend these were synced before: if they reached the
        // classification they would be "deleted locally" → removed remotely.
        ".obsidian/community-plugins.json": { hash: "old", mtime: 1 },
        "a/.git/config": { hash: "old", mtime: 1 },
      } as Record<string, { hash: string; mtime: number }>,
      baseRoot: root,
      lastSync: 0,
    };
    const plugin = {
      app: { vault },
      settings,
      connection: () => ({ appFolder: "/Apps/Obsidian Sync" }),
      getClient: () => client,
      remoteRoot: () => root,
      saveSettings: async () => {},
    };
    const engine = new SyncEngine(plugin as never);
    const res = await engine.run();
    expect(res).not.toBeNull();
    expect(written).toEqual(["notes/hello.md"]);
    expect(removed).toEqual([]);
    expect(res!.downloaded).toBe(1);
    expect(res!.uploaded).toBe(1);
    expect(res!.errors).toBe(0);
  });
});
