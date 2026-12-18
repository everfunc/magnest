import { basename, dirname, fromFileUrl, join } from "@std/path";
import { addFromChat, isInternal, readInternalDomains } from "./collect.ts";
import { loadCatalog, setFrontmatterField } from "./catalog.ts";
import type { HubConfig } from "./hubconfig.ts";
import { withLock, writeAtomic } from "./store.ts";
import { canonicalize } from "./url.ts";
import { loadRules, mergeTier2, scanRepo, scoreTags, type Signals, type TagResult } from "./tags.ts";
import { askNoul, buildState, type DecisionCfg, DEFAULT_DECISIONS, loadVocab, readKey } from "./jev.ts";
import type { Env } from "./hub.ts";
import type { Runner } from "./sources/types.ts";

export type RepoMeta = {
  private?: boolean;
  description?: string;
  stars?: number;
  license?: string;
  topics: string[];
  /** language → share of code bytes */
  languages: Record<string, number>;
};
export type RepoEntry = {
  url: string;
  card?: string;
  path: string;
  branch: string;
  commit: string;
  depth: number;
  cloned_at: string;
  fetched_at: string;
  size_kb: number;
  meta?: RepoMeta;
  tags?: TagResult & { tagged_at: string };
};
export type Registry = { version: 1; repos: Record<string, RepoEntry> };

const README = join(dirname(fromFileUrl(import.meta.url)), "..", "templates", "repos-README.md");
const KEY = /^[\w.-]+\/[\w.-]+$/;

export const reposDir = (hub: string, cfg: HubConfig) => join(hub, cfg.repos?.dir ?? "_repos.nosync");
const registryPath = (hub: string, cfg: HubConfig) => join(reposDir(hub, cfg), "registry.json");

export async function readRegistry(hub: string, cfg: HubConfig): Promise<Registry> {
  try {
    return JSON.parse(await Deno.readTextFile(registryPath(hub, cfg)));
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return { version: 1, repos: {} };
    throw new Error(`${registryPath(hub, cfg)}: ${(e as Error).message}`);
  }
}

async function updateRegistry(hub: string, cfg: HubConfig, fn: (r: Registry) => void): Promise<void> {
  await withLock(hub, async () => {
    const r = await readRegistry(hub, cfg);
    fn(r);
    const sorted = Object.fromEntries(Object.entries(r.repos).sort(([a], [b]) => a.localeCompare(b)));
    await writeAtomic(registryPath(hub, cfg), JSON.stringify({ ...r, repos: sorted }, null, 2) + "\n");
  });
}

/** "owner/repo" or a GitHub URL → { key: "owner/repo", url }. Only GitHub for now. */
export function parseRepoArg(input: string): { key: string; url: string } {
  const canonical = canonicalize(KEY.test(input) ? `https://github.com/${input}` : input);
  const m = canonical?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/);
  if (!m) {
    throw new Error(`not a GitHub repo: ${input} (expected owner/repo or https://github.com/owner/repo)`);
  }
  return { key: m[1], url: canonical! };
}

async function git(run: Runner, args: string[]): Promise<string> {
  // Hooks never run: nothing from a clone executes on this machine.
  const r = await run("git", ["-c", "core.hooksPath=/dev/null", ...args]);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

/** GitHub metadata via gh; null (not an error) when gh or the network is unavailable. */
export async function fetchMeta(key: string, cfg: HubConfig, run: Runner): Promise<RepoMeta | null> {
  const env: Record<string, string> = {};
  if (cfg.catalog?.gh_user) {
    const tok = await run("gh", ["auth", "token", "--user", cfg.catalog.gh_user]);
    if (tok.code === 0) env.GH_TOKEN = tok.stdout.trim();
  }
  const repo = await run("gh", ["api", `repos/${key}`], env);
  const langs = await run("gh", ["api", `repos/${key}/languages`], env);
  if (repo.code !== 0) return null;
  const j = JSON.parse(repo.stdout);
  const bytes = langs.code === 0 ? JSON.parse(langs.stdout) as Record<string, number> : {};
  const total = Object.values(bytes).reduce((a, b) => a + b, 0) || 1;
  return {
    private: j.private === true,
    description: j.description ?? undefined,
    stars: j.stargazers_count,
    license: j.license?.spdx_id ?? undefined,
    topics: j.topics ?? [],
    languages: Object.fromEntries(Object.entries(bytes).map(([l, b]) => [l, +(b / total).toFixed(3)])),
  };
}

export function signalsOf(scan: Signals, meta: RepoMeta | null | undefined): Signals {
  return {
    flags: [...scan.flags, ...(meta?.topics ?? []).map((t) => `topic:${t}`)],
    nums: {
      ...scan.nums,
      ...Object.fromEntries(Object.entries(meta?.languages ?? {}).map(([l, s]) => [`lang:${l}`, s])),
    },
  };
}

/** Everything tagging needs from outside: commands, the decision API, the environment (for the key). */
export type TagDeps = { run: Runner; env?: Env; fetch?: typeof fetch };

export function decisionCfg(cfg: HubConfig): DecisionCfg | null {
  const d = cfg.repos?.decisions;
  return d === false ? null : { ...DEFAULT_DECISIONS, ...d };
}

async function readReadme(dir: string): Promise<string> {
  for await (const e of Deno.readDir(dir)) {
    if (e.isFile && /^readme(\.md|\.markdown|\.txt)?$/i.test(e.name)) {
      return await Deno.readTextFile(join(dir, e.name));
    }
  }
  return "";
}

/** Tier 1 (rules) then tier 2 (decision model) when configured, keyed and the repo is public. */
async function scoreRepo(
  hub: string,
  cfg: HubConfig,
  e: RepoEntry,
  deps: TagDeps,
  key: string,
): Promise<TagResult> {
  const root = reposDir(hub, cfg);
  const scan = await scanRepo(join(root, e.path));
  const t1 = scoreTags(signalsOf(scan, e.meta), await loadRules(join(root, "tag-rules.json")));
  const dc = decisionCfg(cfg);
  const skip = (why: string): TagResult => ({ ...t1, tier2: { skipped: why } });
  if (!dc) return skip("disabled in magnest.yaml");
  if (!e.meta) return skip("no GitHub metadata (gh unavailable?)");
  if (e.meta.private) return skip("private repo: nothing is sent out");
  const apiKey = await readKey(dc, deps.env ?? {}, deps.run);
  if (!apiKey) return skip(`no key (${dc.key_env} or Keychain "${dc.keychain}")`);
  const vocab = await loadVocab(join(root, "tag-vocab.json"));
  const state = buildState({
    name: key,
    description: e.meta.description,
    topics: e.meta.topics,
    tags: t1.accepted,
    deps: scan.flags.filter((f) => f.startsWith("dep:")).map((f) => f.slice(4)),
    readme: await readReadme(join(root, e.path)),
  });
  try {
    const r = await askNoul(dc, apiKey, state, vocab.tags, deps.fetch);
    return {
      ...mergeTier2(t1, r.probs, dc),
      tier2: { model: r.model, vocab: vocab.version, probs: r.probs, input_tokens: r.input_tokens },
    };
  } catch (err) {
    return skip((err as Error).message);
  }
}

/** Score tags for a clone and mirror accepted ones to its card (when the card exists). */
async function computeTags(
  hub: string,
  cfg: HubConfig,
  e: RepoEntry,
  now: string,
  deps: TagDeps,
  key: string,
) {
  const result = await scoreRepo(hub, cfg, e, deps, key);
  if (e.card) {
    await setFrontmatterField(
      join(hub, e.card),
      "tags",
      result.accepted.length ? `[${result.accepted.join(", ")}]` : null,
      true,
    );
  }
  return { ...result, tagged_at: now };
}

export type CloneResult = { key: string; entry: RepoEntry; fresh: boolean; queued: boolean };

/** Clone (or fetch) a repo into the hub's repos dir, record it, tag it. Refuses internal repos. */
export async function cloneRepo(
  hub: string,
  cfg: HubConfig,
  input: string,
  run: Runner,
  opts: { depth?: number; now?: string; env?: Env; fetch?: typeof fetch } = {},
): Promise<CloneResult> {
  const { key, url } = parseRepoArg(input);
  const domains = await readInternalDomains(hub, cfg);
  if (!domains) throw new Error(`internal list ${cfg.internal} missing — refusing to clone (fail closed)`);
  if (isInternal(url, domains)) {
    throw new Error(`${url} matches the internal list — not cloned into this hub`);
  }

  const now = opts.now ?? new Date().toISOString();
  const depth = opts.depth ?? cfg.repos?.depth ?? 50;
  const root = reposDir(hub, cfg);
  const dest = join(root, key);
  await Deno.mkdir(dirname(dest), { recursive: true });
  const readme = join(root, "README.md");
  if (!await Deno.stat(readme).then(() => true, () => false)) await Deno.copyFile(README, readme);

  const fresh = !await Deno.stat(join(dest, ".git")).then(() => true, () => false);
  if (fresh) {
    await git(run, [
      "clone",
      "--quiet",
      "--depth",
      String(depth),
      "--no-recurse-submodules",
      "--filter=blob:limit=5m",
      `${url}.git`,
      dest,
    ]);
  } else {
    await git(run, [
      "-C",
      dest,
      "fetch",
      "--quiet",
      "--depth",
      String(depth),
      "--no-recurse-submodules",
      "origin",
      "HEAD",
    ]);
    await git(run, ["-C", dest, "reset", "--quiet", "--hard", "FETCH_HEAD"]);
  }
  const commit = await git(run, ["-C", dest, "rev-parse", "HEAD"]);
  const branch = await git(run, ["-C", dest, "rev-parse", "--abbrev-ref", "HEAD"]);
  const du = await run("du", ["-sk", dest]);
  const size_kb = du.code === 0 ? Number(du.stdout.split(/\s/)[0]) : 0;

  const cardPath = (await loadCatalog(hub)).get(url);
  let queued = false;
  if (!cardPath) queued = (await addFromChat(hub, cfg, url, "cloned for a deep read")) === "queued";

  const prev = (await readRegistry(hub, cfg)).repos[key];
  const entry: RepoEntry = {
    url,
    card: cardPath ? basename(cardPath) : undefined,
    path: key,
    branch,
    commit,
    depth,
    cloned_at: prev?.cloned_at ?? now,
    fetched_at: now,
    size_kb,
    meta: (await fetchMeta(key, cfg, run)) ?? prev?.meta,
  };
  entry.tags = await computeTags(hub, cfg, entry, now, { run, env: opts.env, fetch: opts.fetch }, key);
  await updateRegistry(hub, cfg, (r) => void (r.repos[key] = entry));
  return { key, entry, fresh, queued };
}

/** Re-tag clones from what is on disk (no fetch); refreshes GitHub metadata when reachable. */
export async function tagRepos(
  hub: string,
  cfg: HubConfig,
  keys: string[] | "all",
  run: Runner,
  opts: { dryRun?: boolean; now?: string; env?: Env; fetch?: typeof fetch } = {},
): Promise<Record<string, TagResult>> {
  const reg = await readRegistry(hub, cfg);
  const todo = keys === "all" ? Object.keys(reg.repos) : keys.map((k) => parseRepoArg(k).key);
  const catalog = await loadCatalog(hub);
  const out: Record<string, TagResult> = {};
  const now = opts.now ?? new Date().toISOString();
  for (const key of todo) {
    const e = reg.repos[key];
    if (!e) throw new Error(`${key} is not cloned — run \`magnest clone ${key}\``);
    const card = catalog.get(e.url);
    const entry = {
      ...e,
      card: card ? basename(card) : undefined,
      meta: (await fetchMeta(key, cfg, run)) ?? e.meta,
    };
    const deps = { run, env: opts.env, fetch: opts.fetch };
    if (opts.dryRun) {
      out[key] = await scoreRepo(hub, cfg, entry, deps, key);
      continue;
    }
    entry.tags = await computeTags(hub, cfg, entry, now, deps, key);
    out[key] = entry.tags;
    await updateRegistry(hub, cfg, (r) => void (r.repos[key] = entry));
  }
  return out;
}

/** Delete a clone and its registry entry; the card stays. */
export async function removeRepo(hub: string, cfg: HubConfig, input: string): Promise<void> {
  const { key } = parseRepoArg(input);
  const root = reposDir(hub, cfg);
  await Deno.remove(join(root, key), { recursive: true }).catch((e) => {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  });
  await Deno.remove(join(root, key.split("/")[0])).catch(() => {}); // owner dir, only if empty
  await updateRegistry(hub, cfg, (r) => void delete r.repos[key]);
}
