import { basename, extname } from "@std/path";
import { walk } from "@std/fs";
import { crypto } from "@std/crypto";
import { encodeHex } from "@std/encoding/hex";
import type { QueueItem } from "../store.ts";
import type { LocalFilesCfg } from "../hubconfig.ts";
import type { SourceResult } from "./types.ts";

export async function sha256File(path: string): Promise<string> {
  const f = await Deno.open(path);
  try {
    return encodeHex(await crypto.subtle.digest("SHA-256", f.readable));
  } catch (e) {
    try {
      f.close();
    } catch { /* already closed by the stream */ }
    throw e;
  }
}

export type HashCache = Record<string, { size: number; mtime: number; hash: string }>;

/**
 * One SourceResult per root; identical content (same hash) becomes one item with `duplicates`.
 * `cache` (path → size/mtime/hash) avoids re-hashing unchanged files and is updated in place.
 * Unreadable files are skipped and counted, never fail the root.
 */
export async function readLocalFiles(cfg: LocalFilesCfg, cache: HashCache = {}): Promise<SourceResult[]> {
  const exts = cfg.exts?.map((e) => "." + e.toLowerCase().replace(/^\./, ""));
  const results: SourceResult[] = [];
  for (const root of cfg.roots) {
    const label = `file:${root.label}`;
    try {
      if (!(await Deno.stat(root.path)).isDirectory) throw new Error("not a directory");
    } catch (e) {
      results.push({ label, items: [], error: `root not found: ${root.path} (${(e as Error).message})` });
      continue;
    }
    const byHash = new Map<string, QueueItem>();
    let skipped = 0;
    const entries = walk(root.path, { includeDirs: false, followSymlinks: false, skip: [/\/\.[^/]*($|\/)/] });
    for await (const e of entries) {
      const ext = extname(e.name).toLowerCase();
      if (exts && !exts.includes(ext)) continue;
      let hash: string, size: number;
      try {
        const st = await Deno.stat(e.path);
        if (!st.isFile) continue;
        size = st.size;
        const mtime = st.mtime?.getTime() ?? 0;
        const hit = cache[e.path];
        hash = hit && hit.size === size && hit.mtime === mtime ? hit.hash : await sha256File(e.path);
        cache[e.path] = { size, mtime, hash };
      } catch {
        skipped++;
        continue;
      }
      const cur = byHash.get(hash);
      if (cur) {
        (cur.duplicates ??= []).push(e.path);
        continue;
      }
      byHash.set(hash, {
        canonical: `sha256:${hash}`,
        title: basename(e.name, extname(e.name)),
        source: label,
        seen_in: [label],
        scope: root.scope,
        local: true,
        path: e.path,
        format: ext.slice(1) || undefined,
        size,
      });
    }
    results.push({ label, items: [...byHash.values()], skipped });
  }
  return results;
}
