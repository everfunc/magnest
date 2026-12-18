import { assert, assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import { extractText } from "./extract.ts";
import { loadCatalog, readFrontmatter, setFrontmatterField } from "./catalog.ts";
import { readLocalFiles, sha256File } from "./sources/local_files.ts";
import { moveEntry } from "./move.ts";
import { loadHubConfig } from "./hubconfig.ts";
import type { Runner } from "./sources/types.ts";

Deno.test("extractText: missing pdftotext is skipped, not thrown", async () => {
  const dir = await Deno.makeTempDir();
  await Deno.writeTextFile(join(dir, "a.pdf"), "%PDF");
  const throwing: Runner = () => Promise.reject(new Error("Failed to spawn 'pdftotext': entity not found"));
  assertEquals(await extractText(join(dir, "a.pdf"), "pdf", join(dir, "out.md"), throwing), "skipped");
});

Deno.test("setFrontmatterField quotes values so odd paths round-trip", async () => {
  const dir = await Deno.makeTempDir();
  const f = join(dir, "c.md");
  await Deno.writeTextFile(
    f,
    "---\nschema: 1\ncanonical: sha256:abc\ntitle: X\nseen_in: [file:dl]\n---\nbody\n",
  );
  const odd = "/tmp/Notes: draft #2.md";
  await setFrontmatterField(f, "path", odd);
  assertEquals((await readFrontmatter(f)).path, odd);
  assert((await loadCatalog(dir)).has("sha256:abc"));
  assert((await Deno.readTextFile(f)).endsWith("body\n"));
});

Deno.test("readLocalFiles skips unreadable files and keeps the rest", async () => {
  const root = await Deno.makeTempDir();
  await Deno.writeTextFile(join(root, "ok.md"), "fine");
  await Deno.writeTextFile(join(root, "locked.md"), "secret");
  await Deno.chmod(join(root, "locked.md"), 0o000);
  try {
    const [res] = await readLocalFiles({
      type: "local-files",
      roots: [{ label: "dl", path: root, scope: "p" }],
    });
    assertEquals(res.error, undefined);
    assertEquals(res.items.map((i) => i.title), ["ok"]);
    assertEquals(res.skipped, 1);
  } finally {
    await Deno.chmod(join(root, "locked.md"), 0o644);
  }
});

Deno.test("readLocalFiles reuses cached hashes when size and mtime match", async () => {
  const root = await Deno.makeTempDir();
  const p = join(root, "big.md");
  await Deno.writeTextFile(p, "content");
  const st = await Deno.stat(p);
  const cache = { [p]: { size: st.size, mtime: st.mtime!.getTime(), hash: "cafe" } };
  const [res] = await readLocalFiles({
    type: "local-files",
    roots: [{ label: "dl", path: root, scope: "p" }],
  }, cache);
  assertEquals(res.items[0].canonical, "sha256:cafe");
  await Deno.writeTextFile(p, "changed!");
  const [res2] = await readLocalFiles({
    type: "local-files",
    roots: [{ label: "dl", path: root, scope: "p" }],
  }, cache);
  assertEquals(res2.items[0].canonical, `sha256:${await sha256File(p)}`);
  assertEquals(cache[p].hash, await sha256File(p));
});

Deno.test("moveEntry carries extracted text and refuses non-hub targets", async () => {
  const a = await Deno.makeTempDir();
  const b = await Deno.makeTempDir();
  await Deno.writeTextFile(
    join(a, "x.md"),
    "---\nschema: 1\ncanonical: sha256:abc\ntitle: X\nseen_in: [f]\n---\n",
  );
  await Deno.mkdir(join(a, "_state", "extracted"), { recursive: true });
  await Deno.writeTextFile(join(a, "_state", "extracted", "abc.md"), "full text");
  await assertRejects(() => moveEntry(a, b, "sha256:abc"), Error, "not a hub");
  await Deno.writeTextFile(join(b, "magnest.yaml"), "version: 1\n");
  await moveEntry(a, b, "sha256:abc");
  assertEquals(await Deno.readTextFile(join(b, "_state", "extracted", "abc.md")), "full text");
  assertEquals(
    await Deno.stat(join(a, "_state", "extracted", "abc.md")).then(() => true, () => false),
    false,
  );
});

Deno.test("config error for a typo in a source names the property", async () => {
  const dir = await Deno.makeTempDir();
  await Deno.writeTextFile(
    join(dir, "magnest.yaml"),
    "version: 1\nname: r\nscopes: [p]\ninternal: none\nsources:\n  - type: inbox-file\n    path: /x\n    lable: share\n    scope: p\n",
  );
  const err = await assertRejects(() => loadHubConfig(dir, {}));
  const msg = String(err);
  assert(msg.includes("lable"), msg);
  assert(msg.includes("label"), msg);
  assert(!msg.includes("profiles"), msg);
});
