import { assert, assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import { moveEntry } from "./move.ts";
import { appendQueue, readQueue } from "./store.ts";

const card = (canon: string) =>
  `---\nschema: 1\ncanonical: ${canon}\ntitle: X\nseen_in: [repo:ws]\n---\nbody\n`;

async function hubs() {
  const a = await Deno.makeTempDir();
  const b = await Deno.makeTempDir();
  await Deno.writeTextFile(join(b, "magnest.yaml"), "version: 1\n");
  await Deno.writeTextFile(join(a, "x.md"), card("local:ws/x"));
  return { a, b };
}

Deno.test("moveEntry moves the card file between hubs", async () => {
  const { a, b } = await hubs();
  await moveEntry(a, b, "local:ws/x");
  assertEquals(await Deno.stat(join(a, "x.md")).then(() => true, () => false), false);
  assert((await Deno.readTextFile(join(b, "x.md"))).includes("local:ws/x"));
});

Deno.test("moveEntry moves a still-queued item", async () => {
  const a = await Deno.makeTempDir();
  const b = await Deno.makeTempDir();
  await Deno.writeTextFile(join(b, "magnest.yaml"), "version: 1\n");
  await appendQueue(a, [{ canonical: "local:ws/q", source: "repo:ws", seen_in: ["repo:ws"], scope: "work" }]);
  await moveEntry(a, b, "local:ws/q");
  assertEquals((await readQueue(a)).length, 0);
  assertEquals((await readQueue(b)).map((i) => i.canonical), ["local:ws/q"]);
});

Deno.test("moveEntry refuses when target already has it, nothing lost", async () => {
  const { a, b } = await hubs();
  await Deno.writeTextFile(join(b, "other.md"), card("local:ws/x"));
  await assertRejects(() => moveEntry(a, b, "local:ws/x"), Error, "already");
  assert(await Deno.stat(join(a, "x.md")));
});

Deno.test("moveEntry unknown canonical errors", async () => {
  const { a, b } = await hubs();
  await assertRejects(() => moveEntry(a, b, "local:ws/nope"), Error, "not found");
});
