import { walk } from "@std/fs";
import { dirname, fromFileUrl, join, relative } from "@std/path";
import { parse as parseToml } from "@std/toml";
import { parse as parseYaml } from "@std/yaml";

/** A rule: when signal `if` is present, it is evidence of weight w (0..1) for `tag`. */
export type Rule = { if: string; tag: string; w: number };
export type RuleSet = { version: string; accept: number; candidate: number; rules: Rule[] };

/**
 * What a repo shows without anyone interpreting it.
 * flags: "topic:iac", "dep:effect", "file:wrangler.toml"
 * nums:  "lang:TypeScript" → share of code bytes (0..1), "manifests:" → number of manifests read
 */
export type Signals = { flags: string[]; nums: Record<string, number> };

export type Candidate = { tag: string; score: number; evidence: string[] };
export type TagResult = {
  accepted: string[];
  candidates: Candidate[];
  /** Topics no rule knows: the place to grow the rules, never auto-accepted. */
  unmapped: string[];
  rules_version: string;
  /** Tier 2 (decision model): what ran, or why it didn't. Probabilities kept for calibration. */
  tier2?: { model: string; vocab: string; probs: Record<string, number>; input_tokens: number } | {
    skipped: string;
  };
  /** Tags the rules accepted but the decision model rated below `candidate`: worth a human look. */
  disputed?: string[];
};

/** Fold tier-2 probabilities into a tier-1 result: p ≥ accept → accepted, p ≥ candidate → candidate. */
export function mergeTier2(
  t1: TagResult,
  probs: Record<string, number>,
  th: { accept: number; candidate: number },
): TagResult {
  const accepted = new Set(t1.accepted);
  const cands = new Map(t1.candidates.map((c) => [c.tag, { ...c, evidence: [...c.evidence] }]));
  const disputed: string[] = [];
  for (const [tag, p] of Object.entries(probs)) {
    const ev = `jev:p=${+p.toFixed(2)}`;
    if (p >= th.accept) {
      accepted.add(tag);
      cands.delete(tag);
    } else if (accepted.has(tag)) {
      if (p < th.candidate) disputed.push(tag);
    } else if (p >= th.candidate) {
      const c = cands.get(tag) ?? { tag, score: 0, evidence: [] };
      cands.set(tag, { tag, score: Math.max(c.score, +p.toFixed(3)), evidence: [...c.evidence, ev] });
    } else if (cands.has(tag)) {
      cands.get(tag)!.evidence.push(ev);
    }
  }
  return {
    ...t1,
    accepted: [...accepted].sort(),
    candidates: [...cands.values()].sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag)),
    disputed: disputed.sort(),
  };
}

const TAG = /^[a-z0-9-]+:[a-z0-9.+-]+$/;
const slug = (s: string) => s.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9.+-]/g, "");

/** Every (capture, evidence) a rule's condition finds in the signals. */
export function matchRule(cond: string, sig: Signals): { capture: string; evidence: string }[] {
  const ge = cond.match(/^([a-z]+):(.*)>=([\d.]+)$/);
  if (ge) {
    const [, kind, name, thr] = ge;
    return Object.entries(sig.nums).flatMap(([k, v]) => {
      if (!k.startsWith(kind + ":")) return [];
      const n = k.slice(kind.length + 1);
      const ok = name === "*" || n === name;
      return ok && v >= Number(thr) ? [{ capture: n, evidence: `${k}=${+v.toFixed(2)}` }] : [];
    });
  }
  const i = cond.indexOf(":");
  const kind = cond.slice(0, i + 1), pat = cond.slice(i + 1);
  return sig.flags.flatMap((f) => {
    if (!f.startsWith(kind)) return [];
    const v = f.slice(kind.length);
    if (pat.endsWith("*") ? v.startsWith(pat.slice(0, -1)) : v === pat) return [{ capture: v, evidence: f }];
    return [];
  });
}

/** Independent evidence combined with noisy-OR: 1 − Π(1 − wᵢ). */
export const noisyOr = (ws: number[]) => 1 - ws.reduce((p, w) => p * (1 - w), 1);

export function scoreTags(sig: Signals, rs: RuleSet): TagResult {
  const byTag = new Map<string, { ws: number[]; evidence: string[] }>();
  const usedTopics = new Set<string>();
  for (const r of rs.rules) {
    const hits = matchRule(r.if, sig);
    // A rule counts once per tag it yields, however many signals it matched (dep:@effect/* ×20 = one vote).
    const perTag = new Map<string, string[]>();
    for (const h of hits) {
      const tag = r.tag.replace("{name}", slug(h.capture));
      if (!TAG.test(tag)) continue;
      perTag.set(tag, [...(perTag.get(tag) ?? []), h.evidence]);
      if (h.evidence.startsWith("topic:")) usedTopics.add(h.evidence);
    }
    for (const [tag, ev] of perTag) {
      const e = byTag.get(tag) ?? { ws: [], evidence: [] };
      e.ws.push(r.w);
      e.evidence.push(...ev.slice(0, 3));
      byTag.set(tag, e);
    }
  }
  const scored = [...byTag].map(([tag, e]) => ({
    tag,
    score: +noisyOr(e.ws).toFixed(3),
    evidence: [...new Set(e.evidence)],
  })).sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag));
  return {
    accepted: scored.filter((c) => c.score >= rs.accept).map((c) => c.tag).sort(),
    candidates: scored.filter((c) => c.score < rs.accept && c.score >= rs.candidate),
    unmapped: sig.flags.filter((f) => f.startsWith("topic:") && !usedTopics.has(f)).map((f) => f.slice(6)),
    rules_version: rs.version,
  };
}

const DEFAULT_RULES = join(dirname(fromFileUrl(import.meta.url)), "..", "templates", "tag-rules.json");

/** Engine rules, with the hub's file (if any) overriding thresholds and same (if, tag) rules. */
export async function loadRules(hubRulesPath: string): Promise<RuleSet> {
  type File = { version?: number; accept?: number; candidate?: number; rules?: Rule[] };
  const base = JSON.parse(await Deno.readTextFile(DEFAULT_RULES)) as File;
  let hub: File = {};
  try {
    hub = JSON.parse(await Deno.readTextFile(hubRulesPath));
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw new Error(`${hubRulesPath}: ${(e as Error).message}`);
  }
  const rules = new Map<string, Rule>();
  for (const r of [...base.rules ?? [], ...hub.rules ?? []]) {
    if (!(r.w > 0 && r.w < 1)) throw new Error(`rule ${r.if} → ${r.tag}: w must be in (0, 1)`);
    rules.set(`${r.if}|${r.tag}`, r);
  }
  return {
    version: `default@${base.version}` + (hub.version ? `+hub@${hub.version}` : ""),
    accept: hub.accept ?? base.accept ?? 0.6,
    candidate: hub.candidate ?? base.candidate ?? 0.3,
    rules: [...rules.values()],
  };
}

/** Files whose presence says something; checked at the repo root only. */
const FINGERPRINTS = [
  "tsconfig.json",
  "deno.json",
  "deno.jsonc",
  "bun.lock",
  "bun.lockb",
  "go.mod",
  "go.work",
  "Cargo.toml",
  "pyproject.toml",
  "pnpm-workspace.yaml",
  "turbo.json",
  "nx.json",
  "lerna.json",
  "wrangler.toml",
  "wrangler.jsonc",
  "vercel.json",
  "fly.toml",
  "Chart.yaml",
  "Dockerfile",
  "docker-compose.yml",
  "compose.yaml",
  "biome.json",
  ".changeset/config.json",
];
// Example apps, docs sites and fixtures pull in deps the project itself doesn't use.
const SKIP_DIRS =
  /(^|\/)(node_modules|\.git|dist|build|vendor|target|examples?|samples?|fixtures?|tests?|__tests__|docs?|website|site|e2e|benchmarks?)(\/|$)/;
const MANIFESTS = new Set([
  "package.json",
  "deno.json",
  "deno.jsonc",
  "go.mod",
  "Cargo.toml",
  "pyproject.toml",
]);

/** Dependency names declared in one manifest (best effort; unreadable files give nothing). */
export function depsOf(name: string, text: string): { deps: string[]; dev: string[] } {
  try {
    if (name === "package.json") {
      const j = JSON.parse(text);
      return {
        deps: Object.keys({ ...j.dependencies, ...j.peerDependencies }),
        dev: Object.keys(j.devDependencies ?? {}),
      };
    }
  } catch {
    return { deps: [], dev: [] };
  }
  return { deps: runtimeDeps(name, text), dev: [] };
}

function runtimeDeps(name: string, text: string): string[] {
  try {
    if (name.startsWith("deno.json")) {
      const j = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));
      return Object.values<string>(j.imports ?? {}).map((v) =>
        v.replace(/^(jsr:|npm:)/, "").replace(/(?<=.)@[^/]*$/, "")
      );
    }
    if (name === "go.mod") {
      return [...text.matchAll(/^\s*(?:require\s+)?([\w.-]+\.[a-z]+\/[\w./-]+)\s+v/gm)].map((m) => m[1]);
    }
    if (name === "Cargo.toml") {
      const t = parseToml(text) as Record<string, Record<string, unknown>>;
      return Object.keys({ ...t.dependencies, ...(t.workspace?.dependencies as object) });
    }
    if (name === "pyproject.toml") {
      const t = parseToml(text) as { project?: { dependencies?: string[] } };
      return (t.project?.dependencies ?? []).map((d) => d.split(/[\s<>=!~;[]/)[0].toLowerCase());
    }
  } catch { /* malformed manifest */ }
  return [];
}

/**
 * A dep is part of the repo's stack when the root manifest declares it or at least this share of all
 * manifests does. In a monorepo a dep used by one adapter package (react for a React binding, prisma for
 * one provider) describes what the project integrates with, not what it is built on.
 */
export const DEP_SHARE = 0.25;

async function workspacePackages(path: string): Promise<boolean> {
  try {
    const doc = parseYaml(await Deno.readTextFile(path)) as { packages?: unknown } | null;
    return Array.isArray(doc?.packages) && doc.packages.length > 0;
  } catch {
    return false;
  }
}

/** Read-only scan of a clone: fingerprint files and stack deps (manifests up to depth 3). */
export async function scanRepo(dir: string): Promise<Signals> {
  const flags = new Set<string>();
  for (const f of FINGERPRINTS) {
    if (await Deno.stat(join(dir, f)).then(() => true, () => false)) flags.add(`file:${f}`);
  }
  // pnpm-workspace.yaml also holds single-package settings (allowBuilds, catalogs); only `packages` makes a workspace
  if (flags.has("file:pnpm-workspace.yaml") && !(await workspacePackages(join(dir, "pnpm-workspace.yaml")))) {
    flags.delete("file:pnpm-workspace.yaml");
  }
  let manifests = 0;
  const count = { dep: new Map<string, number>(), devdep: new Map<string, number>() };
  for await (const e of walk(dir, { maxDepth: 4, includeDirs: false, followSymlinks: false })) {
    const rel = relative(dir, e.path);
    if (!MANIFESTS.has(e.name) || SKIP_DIRS.test(rel) || rel.split("/").length > 4) continue;
    manifests++;
    const { deps, dev } = depsOf(e.name, await Deno.readTextFile(e.path));
    const root = !rel.includes("/");
    for (const [kind, list] of [["dep", deps], ["devdep", dev]] as const) {
      for (const d of new Set(list)) {
        if (!d) continue;
        if (root) flags.add(`${kind}:${d}`);
        count[kind].set(d, (count[kind].get(d) ?? 0) + 1);
      }
    }
  }
  for (const kind of ["dep", "devdep"] as const) {
    for (const [d, n] of count[kind]) if (n / manifests >= DEP_SHARE) flags.add(`${kind}:${d}`);
  }
  return { flags: [...flags], nums: { "manifests:": manifests } };
}
