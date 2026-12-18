import { exists, walk } from "@std/fs";
import { basename, isAbsolute, join, resolve } from "@std/path";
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
  /** commit_unreadable: the card wrote the hash unquoted and YAML read it as a number. */
  walkthrough?: { path: string; commit?: string; commit_unreadable?: true; date?: string; exists: boolean };
  clone?: string;
};

const str = (
  v: unknown,
) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? undefined : String(v));
const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : v == null ? undefined : [String(v)]);
const norm = (s: string) =>
  s.trim().toLowerCase()
    .replace(/^git@github\.com:/, "github.com/")
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/^(github\.com\/[^/]+\/[^/]+?)(\.git|\/(tree|blob)\/.*)?\/*$/, "$1")
    .replace(/\/+$/, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
  warn: (msg: string) => void = () => {},
): Promise<Shown[]> {
  const q = norm(query);
  if (!q) return [];
  const exact: Shown[] = [], partial: Shown[] = [];
  const seen = new Set<string>();
  for (const h0 of hubs) {
    const h = { ...h0, path: resolve(h0.path) };
    if (seen.has(h.path)) continue; // same hub registered twice
    seen.add(h.path);
    const repos = h.repos ? resolve(h.repos) : join(h.path, "_repos.nosync");
    let registry: Record<string, { path: string }> = {};
    try {
      registry = JSON.parse(await Deno.readTextFile(join(repos, "registry.json"))).repos ?? {};
    } catch { /* no clones in this hub */ }
    // _ and . dirs inside the hub (state, clones) are skipped; the hub's own path may contain them
    const skip = [new RegExp(`^${escape(h.path)}/(.*/)?[_.][^/]*/`), new RegExp(`^${escape(repos)}/`)];
    try {
      for await (const e of walk(h.path, { exts: [".md"], includeDirs: false, skip })) {
        let attrs: Record<string, unknown>, body: string;
        try {
          ({ attrs, body } = extract<Record<string, unknown>>(await Deno.readTextFile(e.path)));
        } catch {
          continue; // not a card
        }
        const url = str(attrs.url);
        const title = str(attrs.title) ?? basename(e.path, ".md");
        const key = repoKey(url);
        const names = [basename(e.path, ".md"), title, url, key, key?.split("/")[1]].filter(Boolean).map((
          s,
        ) => norm(s!));
        const bucket = names.includes(q) ? exact : names.some((n) => n.includes(q)) ? partial : null;
        if (!bucket) continue;
        const shown: Shown = {
          hub: h.name,
          file: e.path,
          title,
          url,
          kind: str(attrs.kind),
          domain: arr(attrs.domain),
          use: arr(attrs.use),
          summary: body.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#")) ?? "",
        };
        const wt = attrs.walkthrough as { path?: unknown; commit?: unknown; date?: unknown } | undefined;
        if (typeof wt?.path === "string") {
          const p = expandHome(wt.path, env);
          const path = isAbsolute(p) ? p : join(h.path, p);
          shown.walkthrough = { path, date: str(wt.date), exists: await exists(path) };
          if (typeof wt.commit === "string") shown.walkthrough.commit = wt.commit;
          else if (wt.commit != null) shown.walkthrough.commit_unreadable = true;
        }
        const reg = key && registry[key];
        if (reg) {
          const p = join(repos, reg.path);
          if (await exists(p)) shown.clone = p;
        }
        bucket.push(shown);
      }
    } catch (err) {
      warn(`hub ${h.name}: ${(err as Error).message.split("\n")[0]}`);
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
    const at = [
      w.commit && `commit ${w.commit}`,
      w.commit_unreadable && "commit unreadable: quote it in the card",
      w.date,
    ]
      .filter(Boolean).join(", ");
    lines.push(`  walkthrough: ${w.exists ? "" : "MISSING "}${w.path}${at ? `  (${at})` : ""}`);
  } else lines.push(`  walkthrough: none`);
  if (c.clone) lines.push(`  clone:       ${c.clone}`);
  return lines.join("\n");
}
