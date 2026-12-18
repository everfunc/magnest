import { loadCatalog, readFrontmatter } from "./catalog.ts";
import type { HubConfig } from "./hubconfig.ts";
import type { Env } from "./hub.ts";
import { askNoul, buildState, loadVocab, readKey } from "./jev.ts";
import { decisionCfg, fetchMeta, reposDir } from "./repos.ts";
import type { Runner } from "./sources/types.ts";
import { join } from "@std/path";

export type Row = {
  threshold: number;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
};
export type Calibration = {
  model: string;
  cards: number;
  rows: Row[];
  /** per tag at the configured accept threshold */
  perTag: Record<string, { tp: number; fp: number; fn: number }>;
  misses: string[];
};

/** Precision/recall of `probs` against hand labels at each threshold (pure; tested). */
export function sweep(
  items: { labels: string[]; probs: Record<string, number> }[],
  thresholds: number[],
): Row[] {
  return thresholds.map((t) => {
    let tp = 0, fp = 0, fn = 0;
    for (const it of items) {
      for (const [tag, p] of Object.entries(it.probs)) {
        const yes = p >= t, truth = it.labels.includes(tag);
        if (yes && truth) tp++;
        else if (yes) fp++;
        else if (truth) fn++;
      }
    }
    const r = (a: number, b: number) => (a + b ? +(a / (a + b)).toFixed(2) : 1);
    return { threshold: t, tp, fp, fn, precision: r(tp, fp), recall: r(tp, fn) };
  });
}

/**
 * Ask the decision model about every card whose `domain` was set by hand, from GitHub data only
 * (no clone needed), and compare. Only `domain:*` tags have hand labels today.
 */
export async function calibrate(hub: string, cfg: HubConfig, run: Runner, env: Env): Promise<Calibration> {
  const dc = decisionCfg(cfg);
  if (!dc) throw new Error("decisions are disabled in magnest.yaml");
  const key = await readKey(dc, env, run);
  if (!key) throw new Error(`no key: set ${dc.key_env} or add Keychain item "${dc.keychain}"`);
  const vocab = await loadVocab(join(reposDir(hub, cfg), "tag-vocab.json"));
  const domainVocab = Object.fromEntries(Object.entries(vocab.tags).filter(([t]) => t.startsWith("domain:")));
  const items: { name: string; labels: string[]; probs: Record<string, number> }[] = [];
  let model = dc.model;
  for (const [canonical, path] of await loadCatalog(hub)) {
    const m = canonical.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/);
    const fm = await readFrontmatter(path);
    if (!m || !Array.isArray(fm.domain) || fm.local === true) continue;
    const meta = await fetchMeta(m[1], cfg, run);
    if (!meta || meta.private) continue;
    const readme = await run("gh", [
      "api",
      `repos/${m[1]}/readme`,
      "-H",
      "Accept: application/vnd.github.raw",
    ]);
    const state = buildState({
      name: m[1],
      description: meta.description,
      topics: meta.topics,
      tags: [],
      deps: [],
      readme: readme.code === 0 ? readme.stdout : "",
    });
    const r = await askNoul(dc, key, state, domainVocab);
    model = r.model;
    items.push({ name: m[1], labels: (fm.domain as string[]).map((d) => `domain:${d}`), probs: r.probs });
  }
  const perTag: Calibration["perTag"] = {};
  const misses: string[] = [];
  for (const it of items) {
    for (const [tag, p] of Object.entries(it.probs)) {
      const yes = p >= dc.accept, truth = it.labels.includes(tag);
      const c = perTag[tag] ??= { tp: 0, fp: 0, fn: 0 };
      if (yes && truth) c.tp++;
      else if (yes) (c.fp++, misses.push(`FP ${it.name} ${tag} p=${p.toFixed(2)}`));
      else if (truth) (c.fn++, misses.push(`FN ${it.name} ${tag} p=${p.toFixed(2)}`));
    }
  }
  return {
    model,
    cards: items.length,
    rows: sweep(items, [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]),
    perTag,
    misses,
  };
}
