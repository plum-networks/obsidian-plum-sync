// The `obsidian` package ships types only. Tests that load the sync engine
// resolve it here (vitest.config.ts): the few runtime pieces the engine uses.
export class TFile {
  constructor(public path: string, public stat: { mtime: number }) {}
}
export class Notice {
  static shown: string[] = [];
  constructor(msg: string) {
    Notice.shown.push(msg);
  }
}
export const normalizePath = (p: string): string => p;
