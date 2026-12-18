import { join } from "@std/path";

export type Scope = string;
export type QueueItem = {
  url?: string;
  canonical: string;
  title?: string;
  note?: string;
  source: string;
  seen_in: string[];
  scope: Scope;
  saved_at?: string;
  folder_hint?: string;
  /** Local resources (repos/files). */
  local?: boolean;
  path?: string;
  format?: string;
  size?: number;
  duplicates?: string[];
  extracted?: "ok" | "none" | "skipped";
};
export type Dropped = { canonical: string; reason: string; at: string };

const stateDir = (hub: string) => join(hub, "_state");
const queuePath = (hub: string) => join(stateDir(hub), "queue.jsonl");
const droppedPath = (hub: string) => join(stateDir(hub), "dropped.jsonl");
const cursorsPath = (hub: string) => join(stateDir(hub), "cursors.json");

// In-process queue per hub: flock is per open file, and several handles waiting in one
// process can stall Deno's blocking pool, so only one caller per process touches flock.
const chains = new Map<string, Promise<unknown>>();

/** Exclusive lock on _state/.lock for the duration of fn (in-process mutex + cross-process flock). */
export function withLock<T>(hub: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(hub) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    await Deno.mkdir(stateDir(hub), { recursive: true });
    const f = await Deno.open(join(stateDir(hub), ".lock"), { create: true, write: true });
    try {
      await f.lock(true);
      return await fn();
    } finally {
      f.close(); // closing releases the flock
    }
  });
  chains.set(hub, run);
  return run;
}

export async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.${crypto.randomUUID()}.tmp`;
  await Deno.writeTextFile(tmp, text);
  await Deno.rename(tmp, path);
}

export async function readJsonl<T>(path: string): Promise<T[]> {
  let text: string;
  try {
    text = await Deno.readTextFile(path);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return [];
    throw e;
  }
  const out: T[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch { /* broken line: skip */ }
  }
  return out;
}

const toJsonl = (rows: unknown[]) =>
  rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "");

// ponytail: rewrite whole file under lock; switch to append-only if queue > 50k lines
async function appendRows(hub: string, path: string, rows: unknown[]): Promise<void> {
  if (!rows.length) return;
  await withLock(hub, async () => {
    const cur = await readJsonl(path);
    await writeAtomic(path, toJsonl([...cur, ...rows]));
  });
}

export const appendQueue = (hub: string, items: QueueItem[]) => appendRows(hub, queuePath(hub), items);
export const appendDropped = (hub: string, items: Dropped[]) => appendRows(hub, droppedPath(hub), items);
export const readQueue = (hub: string) => readJsonl<QueueItem>(queuePath(hub));
export const readDropped = (hub: string) => readJsonl<Dropped>(droppedPath(hub));

/** First n queued items; with `source`, only items seen in a source label starting with it ("gh:", "dia:work"). */
export async function queueNext(hub: string, n: number, source?: string): Promise<QueueItem[]> {
  const all = await readQueue(hub);
  const hit = source
    ? all.filter((i) => [i.source, ...i.seen_in ?? []].some((l) => l.startsWith(source)))
    : all;
  return hit.slice(0, n);
}

export async function queueDone(hub: string, canonicals: string[]): Promise<number> {
  const done = new Set(canonicals);
  return await withLock(hub, async () => {
    const cur = await readQueue(hub);
    const keep = cur.filter((i) => !done.has(i.canonical));
    await writeAtomic(queuePath(hub), toJsonl(keep));
    return cur.length - keep.length;
  });
}

export async function readCursors(hub: string): Promise<Record<string, string>> {
  try {
    return JSON.parse(await Deno.readTextFile(cursorsPath(hub)));
  } catch {
    return {};
  }
}

export async function writeCursors(hub: string, c: Record<string, string>): Promise<void> {
  await withLock(hub, () => writeAtomic(cursorsPath(hub), JSON.stringify(c, null, 2) + "\n"));
}
