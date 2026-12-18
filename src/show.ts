import { exists, walk } from "@std/fs";
import { basename, isAbsolute, join } from "@std/path";
import { extract } from "@std/front_matter/yaml";
import { type Env, expandHome } from "./hub.ts";

export type Shown = {
  hub: string;
  file: string;
  title: string;
  url?: string;
  kind?: string;
  domain?: string[];
  use?: string[];
  summary: string;
  walkthrough?: { path: string; commit?: string; date?: string; exists: boolean };
  clone?: string;
};

const str = (
  v: unknown,
) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? undefined : String(v));
const norm = (s: string) => s.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");

/** owner/repo for a GitHub URL. */
const repoKey = (url = "") => /^https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)/.exec(url)?.[1];

/**
 * Cards whose slug, title, URL or owner/repo match `query`. Exact matches win; with none,
 * every card containing the query is returned. Skips dirs that start with _ or . (clones, state).
 * `repos` is the hub's clone dir (default `_repos.nosync`).
 */
export async function findCards(
  hubs: { name: string; path: string; repos?: string }[],
  query: string,
  env: Env = { HOME: Deno.env.get("HOME") },
): Promise<Shown[]> {
  const q = norm(query);
  const exact: Shown[] = [], partial: Shown[] = [];
  for (const h of hubs) {
    const repos = h.repos ?? join(h.path, "_repos.nosync");
    let registry: Record<string, { path: string }> = {};
    try {
      registry = JSON.parse(await Deno.readTextFile(join(repos, "registry.json"))).repos ?? {};
    } catch { /* no clones in this hub */ }
    for await (const e of walk(h.path, { exts: [".md"], includeDirs: false, skip: [/\/[_.][^/]*\//] })) {
      let attrs: Record<string, unknown>, body: string;
      try {
        ({ attrs, body } = extract<Record<string, unknown>>(await Deno.readTextFile(e.path)));
      } catch {
        continue; // not a card
      }
      const url = str(attrs.url);
      const title = str(attrs.title) ?? basename(e.path, ".md");
      const key = repoKey(url);
      const names = [basename(e.path, ".md"), title, url, key, key?.split("/")[1]].filter(Boolean).map((s) =>
        norm(s!)
      );
      const bucket = names.includes(q) ? exact : names.some((n) => n.includes(q)) ? partial : null;
      if (!bucket) continue;
      const shown: Shown = {
        hub: h.name,
        file: e.path,
        title,
        url,
        kind: str(attrs.kind),
        domain: attrs.domain as string[] | undefined,
        use: attrs.use as string[] | undefined,
        summary: body.trim().split("\n")[0] ?? "",
      };
      const wt = attrs.walkthrough as { path?: unknown; commit?: unknown; date?: unknown } | undefined;
      if (typeof wt?.path === "string") {
        const p = expandHome(wt.path, env);
        const path = isAbsolute(p) ? p : join(h.path, p);
        shown.walkthrough = { path, commit: str(wt.commit), date: str(wt.date), exists: await exists(path) };
      }
      const reg = key && registry[key];
      if (reg) {
        const p = join(repos, reg.path);
        if (await exists(p)) shown.clone = p;
      }
      bucket.push(shown);
    }
  }
  return exact.length ? exact : partial;
}

export function formatShown(c: Shown): string {
  const meta = [
    c.kind,
    c.domain?.length && `domain: ${c.domain.join(", ")}`,
    c.use?.length && `use: ${c.use.join(", ")}`,
  ]
    .filter(Boolean).join(" · ");
  const lines = [`${c.title}  (${c.hub})`, `  card:        ${c.file}`];
  if (c.url) lines.push(`  url:         ${c.url}`);
  if (meta) lines.push(`  meta:        ${meta}`);
  if (c.summary) lines.push(`  summary:     ${c.summary}`);
  if (c.walkthrough) {
    const w = c.walkthrough;
    const at = [w.commit && `commit ${w.commit}`, w.date].filter(Boolean).join(", ");
    lines.push(`  walkthrough: ${w.exists ? "" : "MISSING "}${w.path}${at ? `  (${at})` : ""}`);
  } else lines.push(`  walkthrough: none`);
  if (c.clone) lines.push(`  clone:       ${c.clone}`);
  return lines.join("\n");
}
