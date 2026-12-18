import { join, relative } from "@std/path";
import { gitRemoteToHttps } from "../url.ts";
import type { QueueItem } from "../store.ts";
import type { LocalReposCfg } from "../hubconfig.ts";
import type { Runner, SourceResult } from "./types.ts";

const DEFAULT_DEPTH = 3;

async function isDir(p: string): Promise<boolean> {
  try {
    return (await Deno.stat(p)).isDirectory;
  } catch {
    return false;
  }
}

/** Directories containing .git under root, up to depth; never descends into a repo or excluded/hidden dirs. */
async function findRepos(root: string, depth: number, exclude: Set<string>): Promise<string[]> {
  const out: string[] = [];
  async function visit(dir: string, level: number) {
    if (level > 0 && await exists(join(dir, ".git"))) { // dir or file (worktrees)
      out.push(dir);
      return;
    }
    if (level >= depth) return;
    let entries: Deno.DirEntry[];
    try {
      entries = await Array.fromAsync(Deno.readDir(dir));
    } catch {
      return; // unreadable dir (permissions/TCC): skip it, keep the rest of the root
    }
    for (const e of entries) {
      if (!e.isDirectory || e.name.startsWith(".") || exclude.has(e.name)) continue;
      await visit(join(dir, e.name), level + 1);
    }
  }
  await visit(root, 0);
  return out;
}

async function exists(p: string): Promise<boolean> {
  try {
    await Deno.lstat(p);
    return true;
  } catch {
    return false;
  }
}

/** First paragraph of README (skipping headings/badges), ≤200 chars. */
async function readmeLine(dir: string): Promise<string | undefined> {
  for (const name of ["README.md", "readme.md", "README", "README.rst"]) {
    try {
      const text = await Deno.readTextFile(join(dir, name));
      const line = text.split("\n").map((l) => l.trim()).find((l) =>
        l && !l.startsWith("#") && !l.startsWith("[![") && !l.startsWith("<") && !l.startsWith("!")
      );
      return line?.slice(0, 200);
    } catch { /* next */ }
  }
  return undefined;
}

export async function readLocalRepos(cfg: LocalReposCfg, run: Runner): Promise<SourceResult[]> {
  const exclude = new Set(cfg.exclude ?? ["node_modules", "vendor"]);
  const results: SourceResult[] = [];
  for (const root of cfg.roots) {
    const label = `repo:${root.label}`;
    if (!await isDir(root.path)) {
      results.push({ label, items: [], error: `root not found: ${root.path}` });
      continue;
    }
    const items: QueueItem[] = [];
    for (const dir of await findRepos(root.path, root.depth ?? DEFAULT_DEPTH, exclude)) {
      const r = await run("git", ["-C", dir, "remote", "get-url", "origin"]);
      const remote = r.code === 0 ? gitRemoteToHttps(r.stdout) : null;
      const rel = relative(root.path, dir);
      items.push({
        url: remote ?? undefined,
        canonical: remote ?? `local:${root.label}/${rel}`,
        title: dir.split("/").pop(),
        note: await readmeLine(dir),
        source: label,
        seen_in: [label],
        scope: root.scope,
        local: true,
        path: dir,
      });
    }
    results.push({ label, items });
  }
  return results;
}
