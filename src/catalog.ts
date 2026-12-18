import { walk } from "@std/fs";
import { extract } from "@std/front_matter/yaml";
import { canonicalize } from "./url.ts";
import { writeAtomic } from "./store.ts";

/** canonical → card file path, for every <hub>/*.md (skips dirs starting with _ or .). */
export async function loadCatalog(hub: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for await (const e of walk(hub, { exts: [".md"], includeDirs: false, skip: [/\/[_.][^/]*\//] })) {
    try {
      const { attrs } = extract<{ url?: string; canonical?: string }>(await Deno.readTextFile(e.path));
      const c = attrs.canonical ?? (attrs.url ? canonicalize(attrs.url) : null);
      if (c) out.set(c, e.path);
    } catch { /* not a resource file */ }
  }
  return out;
}

const SEEN = /^seen_in:\s*\[(.*)\]\s*$/m;

/** Adds labels to the flow-style `seen_in: [...]` line only; true when the file changed. */
export async function addSeenIn(path: string, labels: string[]): Promise<boolean> {
  const text = await Deno.readTextFile(path);
  const m = text.match(SEEN);
  if (!m) return false; // ponytail: flow-style only; triage always writes seen_in as [a, b]
  const cur = m[1].split(",").map((s) => s.trim()).filter(Boolean);
  const add = labels.filter((l) => !cur.includes(l));
  if (!add.length) return false;
  await writeAtomic(path, text.replace(SEEN, `seen_in: [${[...cur, ...add].join(", ")}]`));
  return true;
}

/** Set (or with null remove) a top-level `key: value` line inside the frontmatter block only. */
export async function setFrontmatterField(
  path: string,
  key: string,
  value: string | null,
  raw = false,
): Promise<boolean> {
  const text = await Deno.readTextFile(path);
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return false;
  const lines = m[1].split("\n");
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  const next = value === null
    ? null
    : `${key}: ${raw || /^[\w./~@+-]+$/.test(value) ? value : JSON.stringify(value)}`;
  if (i >= 0 && lines[i] === next) return false;
  if (i < 0 && next === null) return false;
  if (i >= 0) next === null ? lines.splice(i, 1) : (lines[i] = next);
  else lines.push(next!);
  await writeAtomic(path, `---\n${lines.join("\n")}\n---\n` + text.slice(m[0].length));
  return true;
}

export async function readFrontmatter(path: string): Promise<Record<string, unknown>> {
  try {
    return extract<Record<string, unknown>>(await Deno.readTextFile(path)).attrs;
  } catch {
    return {};
  }
}
