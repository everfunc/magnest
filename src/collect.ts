import { join } from "@std/path";
import { addSeenIn, loadCatalog, readFrontmatter, setFrontmatterField } from "./catalog.ts";
import { extractText } from "./extract.ts";
import {
  appendDropped,
  appendQueue,
  type Dropped,
  type QueueItem,
  readCursors,
  readDropped,
  readQueue,
  type Scope,
  withLock,
  writeAtomic,
  writeCursors,
} from "./store.ts";
import { canonicalize } from "./url.ts";
import { readSources } from "./sources/registry.ts";
import { denoRunner, type Runner, type SourceResult } from "./sources/types.ts";
import type { HubConfig, LocalFilesCfg } from "./hubconfig.ts";
import type { Env } from "./hub.ts";

export type Summary = {
  new: number;
  dup: number;
  dropped: number;
  skipped: number;
  errors: Record<string, string>;
  /** Items seen this run per source label, for --dry-run reports. */
  bySource: Record<string, QueueItem[]>;
  internal: QueueItem[];
  /** Local items whose scope is outside cfg.local_scopes: suggest moving them to another hub. */
  warnings: string[];
};

export type CollectOpts = { hubDir: string; cfg: HubConfig; dryRun: boolean; run?: Runner; env?: Env };

/** Lines of _state/internal-domains.txt; null when missing/unreadable (callers must fail closed). */
export async function readInternalDomains(hub: string, cfg: HubConfig): Promise<string[] | null> {
  if (cfg.internal === "none") return [];
  const path = cfg.internal.startsWith("/") ? cfg.internal : join(hub, cfg.internal);
  try {
    return (await Deno.readTextFile(path))
      .split("\n").map((l) =>
        l.replace(/#.*/, "").trim().toLowerCase().replace(/^www\./, "").replace(/\/+$/, "")
      )
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** Entry `host` matches host and subdomains; entry `host/path` matches that path prefix (whole segments). */
export function isInternal(url: string, entries: string[]): boolean {
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const hostPath = (host + u.pathname.toLowerCase()).replace(/\/+$/, "");
  return entries.some((e) => {
    if (!e.includes("/")) return host === e || host.endsWith("." + e);
    return hostPath === e || hostPath.startsWith(e + "/");
  });
}

function merge(results: SourceResult[], scopes: Scope[]): Map<string, QueueItem> {
  const rank = (s: Scope) => (scopes.indexOf(s) + 1 || scopes.length + 1);
  const byCanon = new Map<string, QueueItem>();
  for (const r of results) {
    for (const it of r.items) {
      const cur = byCanon.get(it.canonical);
      if (!cur) {
        byCanon.set(it.canonical, { ...it, seen_in: [...it.seen_in] });
        continue;
      }
      for (const l of it.seen_in) if (!cur.seen_in.includes(l)) cur.seen_in.push(l);
      if (rank(it.scope) < rank(cur.scope)) cur.scope = it.scope;
      if (it.path && cur.path && it.path !== cur.path) {
        cur.duplicates = [...new Set([...(cur.duplicates ?? []), it.path, ...(it.duplicates ?? [])])];
      } else if (it.duplicates) cur.duplicates = [...new Set([...(cur.duplicates ?? []), ...it.duplicates])];
      cur.path ??= it.path;
      cur.local ??= it.local;
      cur.title ??= it.title;
      cur.note ??= it.note;
      cur.saved_at ??= it.saved_at;
      cur.folder_hint ??= it.folder_hint;
    }
  }
  return byCanon;
}

/** Read every source, dedupe against catalog/queue/dropped, filter internal links, write (unless dryRun). */
export async function collect(o: CollectOpts): Promise<Summary> {
  const run = o.run ?? denoRunner;
  const cursors = await readCursors(o.hubDir);
  const cachePath = join(o.hubDir, "_state", "hash-cache.json");
  const hashCache = JSON.parse(await Deno.readTextFile(cachePath).catch(() => "{}"));
  const results = await readSources(o.cfg, {
    hubDir: o.hubDir,
    cursors,
    run,
    env: o.env ?? Deno.env.toObject(),
    dryRun: o.dryRun,
    hashCache,
  });
  const sum: Summary = {
    new: 0,
    dup: 0,
    dropped: 0,
    skipped: 0,
    errors: {},
    bySource: {},
    internal: [],
    warnings: [],
  };
  for (const r of results) {
    if (r.error) sum.errors[r.label] = r.error;
    sum.skipped += r.skipped ?? 0;
    sum.bySource[r.label] = r.items;
  }

  const domains = await readInternalDomains(o.hubDir, o.cfg);
  if (!domains) {
    sum.errors["internal-domains"] = `missing or unreadable ${o.cfg.internal} — nothing written`;
    return sum;
  }
  const catalog = await loadCatalog(o.hubDir);
  const queue = await readQueue(o.hubDir);
  const queued = new Map(queue.map((q) => [q.canonical, q]));
  const dropped = new Set((await readDropped(o.hubDir)).map((d) => d.canonical));
  const now = new Date().toISOString();

  const merged = merge(results, o.cfg.scopes);
  if (o.cfg.local_scopes) {
    for (const it of merged.values()) {
      if (it.local && !o.cfg.local_scopes.includes(it.scope)) {
        sum.warnings.push(
          `${it.canonical} (scope ${it.scope}) should move to another hub: magnest move ${it.canonical} --to <hub>`,
        );
      }
    }
  }
  const toQueue: QueueItem[] = [];
  const pathUpdates: [string, string][] = [];
  const toDrop: Dropped[] = [];
  const seenUpdates: [string, string[]][] = [];
  let queueChanged = false;
  for (const it of merged.values()) {
    if (dropped.has(it.canonical)) continue;
    if (isInternal(it.canonical, domains)) {
      toDrop.push({ canonical: it.canonical, reason: "internal-tool", at: now });
      sum.internal.push(it);
      continue;
    }
    const file = catalog.get(it.canonical);
    if (file) {
      seenUpdates.push([file, it.seen_in]);
      if (it.local && it.path) {
        // Only re-point the card when its current path no longer exists (moved/renamed), so a card
        // pointing at one of several identical copies stays where the user put it.
        const cur = (await readFrontmatter(file)).path;
        const all = [it.path, ...(it.duplicates ?? [])];
        if (typeof cur !== "string" || !all.includes(cur)) pathUpdates.push([file, it.path]);
      }
      sum.dup++;
      continue;
    }
    const q = queued.get(it.canonical);
    if (q) {
      for (const l of it.seen_in) if (!q.seen_in.includes(l)) (q.seen_in.push(l), queueChanged = true);
      continue;
    }
    toQueue.push(it);
  }
  sum.new = toQueue.length;
  sum.dropped = toDrop.length;

  // Local files known to the catalog but found in no root this run (and gone from their path) → missing.
  const filesOk = results.filter((r) => r.label.startsWith("file:")).every((r) => !r.error);
  // (a source-level failure is labelled "file:*", so it also disables missing-marking)
  const missing: string[] = [];
  if (filesOk && o.cfg.sources.some((s) => s.type === "local-files")) {
    for (const [canon, file] of catalog) {
      if (!canon.startsWith("sha256:") || merged.has(canon)) continue;
      const p = (await readFrontmatter(file)).path;
      if (typeof p === "string" && !(await Deno.stat(p).then(() => true, () => false))) missing.push(file);
    }
  }
  if (o.dryRun) return sum;

  const extractedDir = join(o.hubDir, "_state", "extracted");
  for (const it of toQueue) {
    if (!it.canonical.startsWith("sha256:") || !it.path) continue;
    // extraction is best-effort: a failure never stops the run
    const src = o.cfg.sources.find((s): s is LocalFilesCfg => s.type === "local-files");
    const max = src?.max_mb ?? 500;
    if ((it.size ?? 0) > max * 1024 * 1024) {
      it.extracted = "skipped";
      continue;
    }
    await Deno.mkdir(extractedDir, { recursive: true });
    it.extracted = await extractText(
      it.path,
      it.format,
      join(extractedDir, `${it.canonical.slice(7)}.md`),
      run,
    );
  }

  if (queueChanged) {
    await withLock(o.hubDir, async () => {
      const path = join(o.hubDir, "_state", "queue.jsonl");
      const cur = await readQueue(o.hubDir);
      const merged = cur.map((c) => queued.get(c.canonical) ?? c);
      await writeAtomic(path, merged.map((m) => JSON.stringify(m)).join("\n") + (merged.length ? "\n" : ""));
    });
  }
  await appendQueue(o.hubDir, toQueue);
  await appendDropped(o.hubDir, toDrop);
  for (const [file, labels] of seenUpdates) await withLock(o.hubDir, () => addSeenIn(file, labels));
  for (const [file, path] of pathUpdates) {
    await withLock(o.hubDir, async () => {
      await setFrontmatterField(file, "path", path);
      await setFrontmatterField(file, "missing", null);
    });
  }
  for (const file of missing) await withLock(o.hubDir, () => setFrontmatterField(file, "missing", "true"));
  if (o.cfg.sources.some((s) => s.type === "local-files")) {
    await withLock(o.hubDir, () => writeAtomic(cachePath, JSON.stringify(hashCache)));
  }
  const next = { ...cursors };
  for (const r of results) if (!r.error && r.cursor !== undefined) next[r.label] = r.cursor;
  await writeCursors(o.hubDir, next);
  return sum;
}

/** "save ref <url>" from chat: same dedupe and internal filter as collect. */
export async function addFromChat(
  hub: string,
  cfg: HubConfig,
  rawUrl: string,
  note: string | undefined,
): Promise<"queued" | "exists" | "internal" | "invalid" | "no-filter"> {
  const canonical = canonicalize(rawUrl);
  if (!canonical) return "invalid";
  const domains = await readInternalDomains(hub, cfg);
  if (!domains) return "no-filter";
  if (isInternal(canonical, domains)) return "internal";
  const known = (await loadCatalog(hub)).has(canonical) ||
    (await readQueue(hub)).some((q) => q.canonical === canonical) ||
    (await readDropped(hub)).some((d) => d.canonical === canonical);
  if (known) return "exists";
  await appendQueue(hub, [{
    url: rawUrl,
    canonical,
    note: note || undefined,
    source: "chat",
    seen_in: ["chat"],
    scope: cfg.scopes[0],
    saved_at: new Date().toISOString(),
  }]);
  return "queued";
}
