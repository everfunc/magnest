import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { readLocalFiles, sha256File } from "./local_files.ts";
import type { LocalFilesCfg } from "../hubconfig.ts";

const cfg = (root: string): LocalFilesCfg => ({
  type: "local-files",
  roots: [{ label: "dl", path: root, scope: "personal" }],
  exts: ["pdf", "md"],
});

Deno.test("readLocalFiles hashes matching files, dedupes identical content", async () => {
  const root = await Deno.makeTempDir();
  await Deno.mkdir(join(root, "sub"));
  await Deno.writeTextFile(join(root, "Guide.pdf"), "same bytes");
  await Deno.writeTextFile(join(root, "sub", "copy.pdf"), "same bytes");
  await Deno.writeTextFile(join(root, "notes.md"), "# notes");
  await Deno.writeTextFile(join(root, "skip.mp4"), "video");
  const [res] = await readLocalFiles(cfg(root));
  assertEquals(res.label, "file:dl");
  assertEquals(res.items.length, 2);
  const pdf = res.items.find((i) => i.format === "pdf")!;
  assertEquals(pdf.canonical, `sha256:${await sha256File(join(root, "Guide.pdf"))}`);
  assertEquals(pdf.title, "Guide");
  assertEquals(pdf.local, true);
  assertEquals(pdf.size, 10);
  assertEquals(pdf.duplicates?.length, 1);
  assert([pdf.path, ...pdf.duplicates!].includes(join(root, "sub", "copy.pdf")));
});

Deno.test("readLocalFiles missing root reports error", async () => {
  const [res] = await readLocalFiles(cfg("/nonexistent"));
  assert(res.error);
});
