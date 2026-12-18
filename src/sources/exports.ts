import { join } from "@std/path";
import type { QueueItem } from "../store.ts";
import type { SourceResult } from "./types.ts";

export type ExportParser = {
  name: string;
  label: string;
  detect(file: string, text: string): boolean;
  parse(text: string): QueueItem[];
};

/** Parsers for platform export formats (X, TikTok, Instagram, Facebook, Substack); added per real sample. */
export const PARSERS: ExportParser[] = [];

/** Parse every file directly in _inbox/; recognized → moved to _inbox/done/, unknown → error, left in place. */
export async function readExports(
  inboxDir: string,
  parsers: ExportParser[] = PARSERS,
  move = true,
): Promise<SourceResult[]> {
  const results: SourceResult[] = [];
  let entries: Deno.DirEntry[];
  try {
    entries = await Array.fromAsync(Deno.readDir(inboxDir));
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return [];
    throw e;
  }
  for (const e of entries.filter((e) => e.isFile && !e.name.startsWith("."))) {
    const path = join(inboxDir, e.name);
    const text = await Deno.readTextFile(path);
    const p = parsers.find((p) => p.detect(e.name, text));
    if (!p) {
      results.push({ label: `export:${e.name}`, items: [], error: `unknown export: ${e.name}` });
      continue;
    }
    try {
      const items = p.parse(text);
      if (move) {
        await Deno.mkdir(join(inboxDir, "done"), { recursive: true });
        await Deno.rename(path, join(inboxDir, "done", e.name));
      }
      results.push({ label: p.label, items });
    } catch (err) {
      results.push({
        label: p.label,
        items: [],
        error: `${p.name} failed on ${e.name}: ${(err as Error).message}`,
      });
    }
  }
  return results;
}
