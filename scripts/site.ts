// Builds the GitHub Pages site: the landing page (site/index.html) and the docs (README.md), in site/layout.html.
//   deno run -A scripts/site.ts <out-dir>
import { copy } from "@std/fs";
import { join } from "@std/path";
import { marked } from "marked";
import { MAGPIE, PALETTE } from "../src/banner.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const BLOB = "https://github.com/everfunc/magnest/blob/main/";

/** GitHub's heading anchor: lowercase, drop punctuation, spaces to dashes. */
export const slug = (text: string) =>
  text.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim().replace(/\s/g, "-");

/** README → docs HTML: anchors on headings, repo files linked on GitHub. */
export function docsHtml(readme: string): string {
  const html = marked.parse(readme, { gfm: true, async: false }) as string;
  const seen = new Map<string, number>();
  return html
    .replace(/<h([1-6])>(.*?)<\/h\1>/g, (_, n, inner) => {
      // GitHub suffixes repeated headings: x, x-1, x-2
      const base = slug(inner);
      const n2 = seen.get(base) ?? 0;
      seen.set(base, n2 + 1);
      return `<h${n} id="${n2 ? `${base}-${n2}` : base}">${inner}</h${n}>`;
    })
    .replace(
      /href="(?!https?:|#|mailto:)([^"]+\.(?:md|json|ts|yml|py)|LICENSE)"/g,
      (_, p) => `href="${BLOB}${p}"`,
    );
}

/** Pictures set between chapters: before the chapter with this id. */
const PLATES: Record<string, string> = {
  "what-you-get":
    `<figure class="plate"><img src="img/nest-eggs-1907.jpg" width="1400" height="909" alt="A magpie's nest seen from above: a cup of fine twigs holding eight speckled eggs, inside a heap of sticks"><figcaption>A magpie's nest, Sweden, 27 April 1907.</figcaption></figure>`,
  "a-card":
    `<figure class="plate"><img src="img/wormianum-shelves.jpg" width="640" height="440" alt="Shelves in an engraved cabinet of curiosities, each labelled: Conchiliata, Varia, Animalium partes"><figcaption>Labelled shelves in Ole Worm's cabinet, 1655.</figcaption></figure>`,
  "tags-two-tiers-always-with-evidence":
    `<figure class="plate"><img src="img/museum-wormianum-1655.jpg" width="1400" height="1167" alt="Engraving of a room crowded with collected objects, shells, bones, a stuffed bear, every shelf labelled"><figcaption>Ole Worm's cabinet of curiosities, 1655: everything he found, sorted and labelled.</figcaption></figure>`,
  "safety-by-default":
    `<figure class="plate"><img src="img/nest-tree-1921.jpg" width="1400" height="955" alt="A large magpie nest of sticks in a bare tree above a ploughed field"><figcaption>A magpie's nest above a field, Sweden, 19 April 1921.</figcaption></figure>`,
};

/** Docs HTML in chapters (one section per h2), with pictures between some, and the contents list. */
export function chapters(html: string): { toc: string; doc: string } {
  const parts = html.split(/(?=<h2 id=")/);
  const toc: string[] = [];
  const doc = parts.map((p) => {
    const m = /^<h2 id="([^"]+)">(.*?)<\/h2>/.exec(p);
    if (!m) return p;
    toc.push(`<li><a href="#${m[1]}">${m[2].replace(/<[^>]+>/g, "")}</a></li>`);
    return `${PLATES[m[1]] ?? ""}<section aria-labelledby="${m[1]}">${p}</section>`;
  }).join("");
  return { toc: toc.join(""), doc };
}

const stripEmoji = (s: string) => s.replace(/\p{Extended_Pictographic}\uFE0F?\s?/gu, "");

function page(layout: string, o: { title: string; content: string; css?: string; active: "home" | "docs" }) {
  return layout.replace("{{title}}", () => o.title).replace("{{css}}", () => o.css ?? "")
    .replace("{{nav-home}}", () => o.active === "home" ? 'aria-current="page"' : "")
    .replace("{{nav-docs}}", () => o.active === "docs" ? 'aria-current="page"' : "")
    .replace("{{content}}", () => o.content);
}

export async function build(out: string) {
  const layout = await Deno.readTextFile(join(ROOT, "site/layout.html"));
  await Deno.mkdir(join(out, "assets"), { recursive: true });
  for (const f of ["banner.svg", "terminal.svg", "logo.svg", "logo.png"]) {
    await copy(join(ROOT, "assets", f), join(out, "assets", f), { overwrite: true });
  }
  // same banner without its backing panel, so the magpie sits on the page
  const banner = await Deno.readTextFile(join(ROOT, "assets/banner.svg"));
  await Deno.writeTextFile(
    join(out, "assets/banner-clear.svg"),
    banner.replace(/<rect width="\d+" height="\d+" fill="#[0-9a-f]+"\/>\n?/i, ""),
  );
  const home = await Deno.readTextFile(join(ROOT, "site/index.html"));
  await Deno.writeTextFile(
    join(out, "index.html"),
    page(layout, { title: "magnest", content: home, active: "home" }),
  );
  // the README's centered header (banner, badges, demo) is the landing page's job; docs start at the first section
  const readme = (await Deno.readTextFile(join(ROOT, "README.md"))).replace(
    /^<div align="center">[\s\S]*?<\/div>\s*---\s*/,
    "",
  );
  const { toc, doc } = chapters(docsHtml(stripEmoji(readme)));
  const docsPage = (await Deno.readTextFile(join(ROOT, "site/docs.html")))
    .replace("{{toc}}", () => toc).replace("{{doc}}", () => doc);
  await Deno.writeTextFile(
    join(out, "docs.html"),
    page(layout, { title: "magnest docs", content: docsPage, active: "docs" }),
  );
  await copy(join(ROOT, "site/img"), join(out, "img"), { overwrite: true });
  // the hero sky draws the terminal banner's magpie: one grid, one palette
  const sky = await Deno.readTextFile(join(ROOT, "site/sky.js"));
  await Deno.writeTextFile(
    join(out, "sky.js"),
    `const MAGPIE = ${JSON.stringify(MAGPIE)};\nconst PALETTE = ${JSON.stringify(PALETTE)};\n${sky}`,
  );
  await Deno.writeTextFile(join(out, ".nojekyll"), "");
}

if (import.meta.main) {
  if (!Deno.args[0]) {
    console.error("usage: site.ts <out-dir>");
    Deno.exit(1);
  }
  await build(Deno.args[0]);
  console.log(`site → ${Deno.args[0]}`);
}
