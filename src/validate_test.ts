import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { validateHub } from "./validate.ts";
import type { HubConfig } from "./hubconfig.ts";

const cfg: HubConfig = {
  version: 1,
  name: "refs",
  scopes: ["personal", "work"],
  language: "vi",
  vocab: { useful_for: ["proj-a"] },
  internal: "none",
  sources: [],
};

const good = `---
schema: 1
url: https://github.com/baserow/baserow
title: Baserow
kind: app
domain: [db, agent]
use: [architecture]
useful_for: [proj-a]
scope: personal
level: 1
seen_in: [gh:alice]
saved_at: 2026-11-27
---
Airtable tự host.
`;

async function hubWith(files: Record<string, string>): Promise<string> {
  const hub = await Deno.makeTempDir();
  for (const [name, text] of Object.entries(files)) await Deno.writeTextFile(join(hub, name), text);
  return hub;
}

Deno.test("valid file has no errors", async () => {
  assertEquals(await validateHub(await hubWith({ "a.md": good }), cfg), []);
});

Deno.test("unknown kind and missing schema are reported", async () => {
  const hub = await hubWith({
    "bad-kind.md": good.replace("kind: app", "kind: framework"),
    "no-schema.md": good.replace("schema: 1\n", ""),
  });
  const res = await validateHub(hub, cfg);
  assertEquals(res.length, 2);
  assert(res.find((r) => r.file.endsWith("bad-kind.md"))!.errors.join(" ").includes("kind"));
  assert(res.find((r) => r.file.endsWith("no-schema.md"))!.errors.join(" ").includes("schema"));
});

Deno.test("level 2 needs ## Đọc sâu section", async () => {
  const res = await validateHub(await hubWith({ "deep.md": good.replace("level: 1", "level: 2") }), cfg);
  assert(res[0].errors.includes("level 2 needs ## Đọc sâu"));
  assertEquals(
    await validateHub(
      await hubWith({ "deep.md": good.replace("level: 1", "level: 2") + "\n## Đọc sâu\nx\n" }),
      cfg,
    ),
    [],
  );
});

Deno.test("files in _ dirs and broken frontmatter", async () => {
  const hub = await hubWith({ "broken.md": "---\nurl: [\n---\n" });
  await Deno.mkdir(join(hub, "_views"));
  await Deno.writeTextFile(join(hub, "_views", "x.md"), "not a resource");
  const res = await validateHub(hub, cfg);
  assertEquals(res.length, 1);
  assert(res[0].file.endsWith("broken.md"));
});

Deno.test("walkthrough path must exist (hub-relative or ~/)", async () => {
  const card = (p: string) =>
    good.replace("saved_at:", `walkthrough: { path: "${p}", commit: abc1234 }\nsaved_at:`);
  const hub = await hubWith({
    "ok.md": card("_walkthroughs/ok.md"),
    "gone.md": card("_walkthroughs/gone.md"),
  });
  await Deno.mkdir(join(hub, "_walkthroughs"));
  await Deno.writeTextFile(join(hub, "_walkthroughs", "ok.md"), "# report\n");
  const home = await Deno.makeTempDir();
  await Deno.writeTextFile(join(home, "r.md"), "# report\n");
  await Deno.writeTextFile(join(hub, "home.md"), card("~/r.md"));
  const res = await validateHub(hub, cfg, { HOME: home });
  assertEquals(res.map((r) => r.file.split("/").pop()), ["gone.md"]);
  assertEquals(res[0].errors, ["walkthrough not found: _walkthroughs/gone.md"]);
});
