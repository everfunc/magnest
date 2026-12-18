import { join } from "@std/path";
import type { HubConfig } from "../hubconfig.ts";
import type { Env } from "../hub.ts";
import { readChromium } from "./chromium.ts";
import { readGithub } from "./github.ts";
import { readInbox } from "./inbox.ts";
import { readExports } from "./exports.ts";
import { readLocalRepos } from "./local_repos.ts";
import { type HashCache, readLocalFiles } from "./local_files.ts";
import type { Runner, SourceResult } from "./types.ts";

export type SourceCtx = {
  hubDir: string;
  cursors: Record<string, string>;
  run: Runner;
  env: Env;
  dryRun: boolean;
  hashCache?: HashCache;
};

/** Read every configured source (+ the implicit <hub>/_inbox export dir). A failing source never throws. */
export async function readSources(cfg: HubConfig, ctx: SourceCtx): Promise<SourceResult[]> {
  const out: SourceResult[] = [];
  for (const s of cfg.sources) {
    try {
      switch (s.type) {
        case "chromium-bookmarks":
          out.push(...await readChromium(s, ctx.env));
          break;
        case "github-stars":
          out.push(...await readGithub(s.accounts, ctx.cursors, ctx.run));
          break;
        case "inbox-file":
          out.push(await readInbox(s.path, Number(ctx.cursors[s.label] ?? 0), s.label, s.scope));
          break;
        case "local-repos":
          out.push(...await readLocalRepos(s, ctx.run));
          break;
        case "local-files":
          out.push(...await readLocalFiles(s, ctx.hashCache));
          break;
      }
    } catch (e) {
      const label = s.type === "local-files" ? "file:*" : s.type === "local-repos" ? "repo:*" : s.type;
      out.push({ label, items: [], error: (e as Error).message });
    }
  }
  try {
    out.push(...await readExports(join(ctx.hubDir, "_inbox"), undefined, !ctx.dryRun));
  } catch (e) {
    out.push({ label: "export", items: [], error: (e as Error).message });
  }
  return out;
}
