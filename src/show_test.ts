import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { findCards } from "./show.ts";

const card = (url: string, title: string, extra = "") =>
  `---\nschema: 1\nurl: ${url}\ntitle: ${title}\nkind: app\ndomain: [agent]\n${extra}---\n\nFirst line of summary.\n\n## Deep read\n`;

async function hub() {
  const h = await Deno.makeTempDir();
  await Deno.writeTextFile(join(h, "magnest.yaml"), "version: 1\n");
  await Deno.writeTextFile(join(h, "wt.md"), "# walkthrough\n");
  await Deno.writeTextFile(
    join(h, "pingdotgg-t3code.md"),
    card(
      "https://github.com/pingdotgg/t3code",
      "t3code",
      'walkthrough: { path: "wt.md", commit: 41a83f9, date: 2026-12-18 }\n',
    ),
  );
  await Deno.writeTextFile(join(h, "stablyai-orca.md"), card("https://github.com/stablyai/orca", "orca"));
  await Deno.writeTextFile(join(h, "orca-notes.md"), card("https://example.com/orca-notes", "Orca notes"));
  await Deno.mkdir(join(h, "_repos.nosync", "pingdotgg", "t3code"), { recursive: true });
  await Deno.writeTextFile(
    join(h, "_repos.nosync", "registry.json"),
    JSON.stringify({
      version: 1,
      repos: { "pingdotgg/t3code": { path: "pingdotgg/t3code", commit: "abc" } },
    }),
  );
  return h;
}

Deno.test("show finds a card by repo name and resolves walkthrough and clone", async () => {
  const h = await hub();
  const hits = await findCards([{ name: "test", path: h }], "t3code");
  assertEquals(hits.length, 1);
  const [c] = hits;
  assertEquals(c.file, join(h, "pingdotgg-t3code.md"));
  assertEquals(c.hub, "test");
  assertEquals(c.summary, "First line of summary.");
  assertEquals(c.walkthrough, {
    path: join(h, "wt.md"),
    commit: "41a83f9",
    date: "2026-12-18",
    exists: true,
  });
  assertEquals(c.clone, join(h, "_repos.nosync", "pingdotgg", "t3code"));
});

Deno.test("show accepts owner/repo, file slug and is case-insensitive", async () => {
  const h = await hub();
  for (const q of ["pingdotgg/t3code", "pingdotgg-t3code", "T3CODE", "https://github.com/pingdotgg/t3code"]) {
    assertEquals((await findCards([{ name: "t", path: h }], q)).map((c) => c.title), ["t3code"], q);
  }
});

Deno.test("show prefers an exact match over partial ones", async () => {
  const h = await hub();
  assertEquals((await findCards([{ name: "t", path: h }], "orca")).map((c) => c.title), ["orca"]);
});

Deno.test("show returns every partial match when nothing is exact", async () => {
  const h = await hub();
  assertEquals((await findCards([{ name: "t", path: h }], "orc")).map((c) => c.title).sort(), [
    "Orca notes",
    "orca",
  ]);
});

Deno.test("show flags a walkthrough file that is gone", async () => {
  const h = await hub();
  await Deno.remove(join(h, "wt.md"));
  const [c] = await findCards([{ name: "t", path: h }], "t3code");
  assertEquals(c.walkthrough?.exists, false);
});

Deno.test("show finds nothing and skips _ dirs", async () => {
  const h = await hub();
  await Deno.writeTextFile(join(h, "_repos.nosync", "zzz.md"), card("https://x.dev/zzz", "zzz"));
  assertEquals(await findCards([{ name: "t", path: h }], "zzz"), []);
  assert(!(await findCards([{ name: "t", path: h }], "orca"))[0].clone);
});
