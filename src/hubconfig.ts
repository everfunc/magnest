import { join } from "@std/path";
import { parse } from "@std/yaml";
import { Ajv2020 } from "ajv/dist/2020.js";
import configSchema from "../config.schema.json" with { type: "json" };
import { type Env, expandHome, HUB_CONFIG_FILE } from "./hub.ts";
import type { DecisionCfg } from "./jev.ts";

export type ScopeName = string;
type LabelScope = { label: string; scope: ScopeName };
export type ChromiumCfg = {
  type: "chromium-bookmarks";
  browser?: string;
  path?: string;
  profiles: ({ dir: string; name?: string } & LabelScope)[];
};
export type GithubCfg = { type: "github-stars"; accounts: ({ user: string } & LabelScope)[] };
export type InboxCfg = { type: "inbox-file"; path: string } & LabelScope;
export type Root = { label: string; path: string; depth?: number; scope: ScopeName };
export type LocalReposCfg = { type: "local-repos"; roots: Root[]; exclude?: string[] };
export type LocalFilesCfg = { type: "local-files"; roots: Root[]; exts?: string[]; max_mb?: number };
export type SourceCfg = ChromiumCfg | GithubCfg | InboxCfg | LocalReposCfg | LocalFilesCfg;
export type VocabKey = "kind" | "use" | "domain" | "useful_for";
export type HubConfig = {
  version: 1;
  name: string;
  scopes: ScopeName[];
  language: string;
  vocab: Partial<Record<VocabKey, string[]>>;
  internal: string;
  local_scopes?: ScopeName[];
  catalog?: { gh_user?: string; folder_hints?: Record<string, string> };
  /** Where `magnest clone` keeps clones (relative to the hub) and how deep. */
  repos?: { dir?: string; depth?: number; decisions?: false | Partial<DecisionCfg> };
  /** Where repo-walkthrough writes reports (default `_walkthroughs` in the hub) and its diagram format. */
  walkthrough?: { dir?: string; diagram?: "mermaid" | "excalidraw-obsidian" };
  sources: SourceCfg[];
};

const ajv = new Ajv2020({ allErrors: true });
// Top level without the source union, then each source against the branch its `type` selects,
// so a typo reports the offending property instead of every oneOf branch.
type Branch = { properties: { type: { const: string } } };
const branches = configSchema.$defs.source.oneOf as Branch[];
const SOURCE_TYPES = branches.map((b) => b.properties.type.const);
const topSchema = structuredClone(configSchema) as Record<string, any>; // deno-lint-ignore no-explicit-any
topSchema.properties.sources = {
  type: "array",
  items: { type: "object", required: ["type"], properties: { type: { enum: SOURCE_TYPES } } },
};
const check = ajv.compile(topSchema);
const checkSource = Object.fromEntries(branches.map((b) => [
  b.properties.type.const,
  ajv.compile({ $defs: configSchema.$defs, ...b }),
]));
const describe =
  (prefix: string) => (er: { instancePath: string; message?: string; params?: Record<string, unknown> }) =>
    `${prefix}${er.instancePath || "/"} ${er.message}${
      er.params?.missingProperty ? ` (${er.params.missingProperty})` : ""
    }${er.params?.additionalProperty ? ` ("${er.params.additionalProperty}")` : ""}`;

/** Every (label, scope) a config declares, for uniqueness and scope checks. */
function labels(cfg: HubConfig): LabelScope[] {
  return cfg.sources.flatMap((s): LabelScope[] => {
    switch (s.type) {
      case "chromium-bookmarks":
        return s.profiles;
      case "github-stars":
        return s.accounts;
      case "inbox-file":
        return [s];
      case "local-repos":
      case "local-files":
        return s.roots.map((r) => ({
          label: `${s.type === "local-repos" ? "repo" : "file"}:${r.label}`,
          scope: r.scope,
        }));
    }
  });
}

export async function loadHubConfig(hubDir: string, env: Env): Promise<HubConfig> {
  const file = join(hubDir, HUB_CONFIG_FILE);
  let raw: unknown;
  try {
    raw = parse(await Deno.readTextFile(file));
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) {
      throw new Error(`${file} not found — run \`magnest init ${hubDir}\``);
    }
    const m = (e as Error).message.match(/at line (\d+)/);
    throw new Error(
      `${file}: invalid YAML${m ? ` at line ${m[1]}` : ""}: ${(e as Error).message.split("\n")[0]}`,
    );
  }
  if (!check(raw)) {
    throw new Error(`${file}: ${(check.errors ?? []).slice(0, 5).map(describe("")).join("; ")}`);
  }
  const srcErrors: string[] = [];
  (raw as { sources: { type: string }[] }).sources.forEach((src, i) => {
    const t = src.type;
    const v = checkSource[t];
    if (!v(src)) srcErrors.push(...(v.errors ?? []).map(describe(`/sources/${i} (${t})`)));
  });
  if (srcErrors.length) throw new Error(`${file}: ${srcErrors.slice(0, 5).join("; ")}`);
  const cfg = { language: "en", vocab: {}, ...(raw as object) } as HubConfig;

  const seen = new Set<string>();
  for (const { label, scope } of labels(cfg)) {
    if (seen.has(label)) throw new Error(`${file}: duplicate label "${label}"`);
    seen.add(label);
    if (!cfg.scopes.includes(scope)) {
      throw new Error(`${file}: scope "${scope}" of "${label}" is not in scopes`);
    }
  }
  for (const s of cfg.local_scopes ?? []) {
    if (!cfg.scopes.includes(s)) throw new Error(`${file}: local_scopes "${s}" is not in scopes`);
  }

  if (cfg.walkthrough?.dir) cfg.walkthrough.dir = expandHome(cfg.walkthrough.dir, env);
  for (const s of cfg.sources) {
    if (s.type === "inbox-file") s.path = expandHome(s.path, env);
    if (s.type === "chromium-bookmarks" && s.path) s.path = expandHome(s.path, env);
    if (s.type === "local-repos" || s.type === "local-files") {
      for (const r of s.roots) r.path = expandHome(r.path, env);
    }
  }
  return cfg;
}
