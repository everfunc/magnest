import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { build, docsHtml, slug } from "./site.ts";

Deno.test("slug matches GitHub's heading anchors", () => {
  assertEquals(slug("Tags: two tiers, always with evidence"), "tags-two-tiers-always-with-evidence");
  assertEquals(slug("Safety by default"), "safety-by-default");
});

Deno.test("docs keep README anchors and send repo files to GitHub", () => {
  const html = docsHtml(
    "## Quickstart\n\nSee [releasing](RELEASING.md), [license](LICENSE), [top](#quickstart).\n",
  );
  assert(html.includes('<h2 id="quickstart">Quickstart</h2>'), html);
  assert(html.includes('href="https://github.com/everfunc/magnest/blob/main/RELEASING.md"'), html);
  assert(html.includes('href="https://github.com/everfunc/magnest/blob/main/LICENSE"'), html);
  assert(html.includes('href="#quickstart"'), html);
});

Deno.test("build writes the landing page, docs and assets", async () => {
  const out = await Deno.makeTempDir();
  await build(out);
  const index = await Deno.readTextFile(join(out, "index.html"));
  assert(index.includes("brew install everfunc/tap/magnest"));
  assert(!index.includes("{{"), "unfilled placeholder");
  const docs = await Deno.readTextFile(join(out, "docs.html"));
  for (const id of ["quickstart", "commands", "safety-by-default", "development"]) {
    assert(docs.includes(`id="${id}"`), id);
  }
  assert(!/href="[A-Z]+\.md"/.test(docs), "relative .md link left");
  await Deno.stat(join(out, "assets/banner.svg"));
  await Deno.stat(join(out, ".nojekyll"));
});

Deno.test("docs keep $-patterns literal, underscores and repeated headings like GitHub", async () => {
  const html = docsHtml("## a_b\n\n## Setup\n\n## Setup\n\nRun `echo $'a\\tb'` and \"$&\".\n");
  assert(html.includes('id="a_b"') && html.includes('id="setup"') && html.includes('id="setup-1"'), html);
  const out = await Deno.makeTempDir();
  await build(out);
  assert(!(await Deno.readTextFile(join(out, "docs.html"))).includes("{{content}}"));
});
