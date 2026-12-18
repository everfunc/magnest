import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { buildSchema, writeSchema } from "./schema.ts";
import { validateHub } from "./validate.ts";
import type { HubConfig } from "./hubconfig.ts";

const cfg = (over: Partial<HubConfig> = {}): HubConfig => ({
  version: 1,
  name: "refs",
  scopes: ["personal", "work"],
  language: "en",
  vocab: {},
  internal: "none",
  sources: [],
  ...over,
});

const doc = (fm: string, body = "One line.\n") =>
  `---\nschema: 1\nurl: https://github.com/a/b\ntitle: B\nkind: app\nscope: personal\nlevel: 1\nseen_in: [gh:alice]\n${fm}---\n${body}`;

async function hubWith(files: Record<string, string>) {
  const hub = await Deno.makeTempDir();
  for (const [n, t] of Object.entries(files)) await Deno.writeTextFile(join(hub, n), t);
  return hub;
}

Deno.test("vocab extends domain; useful_for free without vocab, enum with vocab", async () => {
  const hub = await hubWith({ "a.md": doc("domain: [game]\nuseful_for: [anything]\n") });
  assertEquals(await validateHub(hub, cfg({ vocab: { domain: ["game"] } })), []);
  const bad = await validateHub(hub, cfg({ vocab: { domain: ["game"], useful_for: ["x"] } }));
  assertEquals(bad.length, 1);
  assert((await validateHub(hub, cfg())).length === 1, "game not in base domain");
});

Deno.test("scope must be one of hub scopes", async () => {
  const hub = await hubWith({ "a.md": doc("").replace("scope: personal", "scope: acme") });
  assertEquals((await validateHub(hub, cfg())).length, 1);
});

Deno.test("deep-read heading follows hub language", async () => {
  const vi = await hubWith({ "a.md": doc("", "x\n\n## Đọc sâu\ny\n").replace("level: 1", "level: 2") });
  assertEquals(await validateHub(vi, cfg({ language: "vi" })), []);
  assert((await validateHub(vi, cfg({ language: "en" })))[0].errors.join().includes("## Deep read"));
  const xx = await hubWith({
    "a.md": doc("", "x\n\n## Deep read\ny\n").replace("level: 2", "level: 2").replace("level: 1", "level: 2"),
  });
  assertEquals(await validateHub(xx, cfg({ language: "fr" })), []);
});

Deno.test("local entry with path and no url is valid", async () => {
  const text = doc("local: true\npath: ~/x.pdf\ncanonical: sha256:abc\n").replace(
    "url: https://github.com/a/b\n",
    "",
  );
  assertEquals(await validateHub(await hubWith({ "a.md": text }), cfg()), []);
});

Deno.test("writeSchema replaces symlink with generated file", async () => {
  const hub = await Deno.makeTempDir();
  await Deno.writeTextFile(join(hub, "other.json"), "{}");
  await Deno.symlink(join(hub, "other.json"), join(hub, "_schema.json"));
  await writeSchema(hub, cfg({ vocab: { useful_for: ["x"] } }));
  assertEquals((await Deno.lstat(join(hub, "_schema.json"))).isSymlink, false);
  const s = JSON.parse(await Deno.readTextFile(join(hub, "_schema.json")));
  assert(String(s.$comment).includes("generated"));
  assertEquals(s.properties.useful_for.items.enum, ["x"]);
  assertEquals(buildSchema(cfg()).properties.scope.enum, ["personal", "work"]);
});
