import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { addSeenIn, loadCatalog } from "./catalog.ts";

const doc = `---
schema: 1
url: https://github.com/A/b
title: B
seen_in: [gh:alice]
---
Body stays.
`;

Deno.test("loadCatalog maps canonical url to file and skips _ dirs", async () => {
  const hub = await Deno.makeTempDir();
  await Deno.writeTextFile(join(hub, "a-b.md"), doc);
  await Deno.mkdir(join(hub, "_state"));
  await Deno.writeTextFile(join(hub, "_state", "x.md"), doc.replace("A/b", "c/d"));
  const cat = await loadCatalog(hub);
  assertEquals([...cat.keys()], ["https://github.com/a/b"]);
  assertEquals(cat.get("https://github.com/a/b"), join(hub, "a-b.md"));
});

Deno.test("addSeenIn changes only seen_in and is idempotent", async () => {
  const hub = await Deno.makeTempDir();
  const f = join(hub, "a-b.md");
  await Deno.writeTextFile(f, doc);
  assertEquals(await addSeenIn(f, ["chrome:personal", "gh:alice"]), true);
  assertEquals(
    await Deno.readTextFile(f),
    doc.replace("seen_in: [gh:alice]", "seen_in: [gh:alice, chrome:personal]"),
  );
  assertEquals(await addSeenIn(f, ["chrome:personal"]), false);
});
