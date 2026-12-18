import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import {
  appendDropped,
  appendQueue,
  queueDone,
  type QueueItem,
  queueNext,
  readCursors,
  readJsonl,
  withLock,
  writeCursors,
} from "./store.ts";

const item = (n: number): QueueItem => ({
  url: `https://e.com/${n}`,
  canonical: `https://e.com/${n}`,
  source: "test",
  seen_in: ["test"],
  scope: "personal",
});

Deno.test("queue append, next, done", async () => {
  const hub = await Deno.makeTempDir();
  await appendQueue(hub, [item(1), item(2), item(3)]);
  const next = await queueNext(hub, 2);
  assertEquals(next.map((i) => i.canonical), ["https://e.com/1", "https://e.com/2"]);
  assertEquals(await queueDone(hub, ["https://e.com/1"]), 1);
  assertEquals((await queueNext(hub, 10)).length, 2);
});

Deno.test("queue next --source matches any seen_in label by prefix", async () => {
  const hub = await Deno.makeTempDir();
  await appendQueue(hub, [
    { ...item(1), source: "chrome:alice", seen_in: ["chrome:alice"] },
    { ...item(2), source: "dia:work", seen_in: ["dia:work", "gh:you"] }, // merged: also starred
    { ...item(3), source: "gh:you", seen_in: ["gh:you"] },
  ]);
  assertEquals((await queueNext(hub, 10, "gh:")).map((i) => i.canonical), [
    "https://e.com/2",
    "https://e.com/3",
  ]);
  assertEquals((await queueNext(hub, 1, "gh:")).length, 1);
  assertEquals((await queueNext(hub, 10, "dia:work")).length, 1);
});

Deno.test("readJsonl skips broken lines", async () => {
  const dir = await Deno.makeTempDir();
  const f = join(dir, "x.jsonl");
  await Deno.writeTextFile(f, '{"a":1}\n{"a":\n{"a":3}\n');
  assertEquals(await readJsonl<{ a: number }>(f), [{ a: 1 }, { a: 3 }]);
  assertEquals(await readJsonl(join(dir, "missing.jsonl")), []);
});

Deno.test("dropped and cursors persist", async () => {
  const hub = await Deno.makeTempDir();
  await appendDropped(hub, [{ canonical: "https://e.com/x", reason: "internal-tool", at: "2026-11-28" }]);
  assertEquals((await readJsonl(join(hub, "_state", "dropped.jsonl"))).length, 1);
  await writeCursors(hub, { "gh:a": "2026-01-01" });
  assertEquals(await readCursors(hub), { "gh:a": "2026-01-01" });
});

Deno.test("queue_concurrent_append_and_done", async () => {
  const hub = await Deno.makeTempDir();
  await appendQueue(hub, Array.from({ length: 10 }, (_, i) => item(i)));
  const adds = Array.from({ length: 40 }, (_, i) => appendQueue(hub, [item(100 + i)]));
  const dones = Array.from({ length: 10 }, (_, i) => queueDone(hub, [`https://e.com/${i}`]));
  await Promise.all([...adds, ...dones]);
  assertEquals((await queueNext(hub, 1000)).length, 40);
});

Deno.test("withLock serializes", async () => {
  const hub = await Deno.makeTempDir();
  const order: string[] = [];
  await Promise.all([
    withLock(hub, async () => {
      order.push("a1");
      await new Promise((r) => setTimeout(r, 30));
      order.push("a2");
    }),
    withLock(hub, async () => {
      order.push("b1");
      order.push("b2");
    }),
  ]);
  assertEquals(order.join(","), order[0] === "a1" ? "a1,a2,b1,b2" : "b1,b2,a1,a2");
});
