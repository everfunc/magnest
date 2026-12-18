// Builds the GitHub Pages site: the landing page (site/index.html) and the docs (README.md), in site/layout.html.
//   deno run -A scripts/site.ts <out-dir>
import { copy } from "@std/fs";
import { join } from "@std/path";
import { marked } from "marked";

const ROOT = new URL("..", import.meta.url).pathname;
const BLOB = "https://github.com/everfunc/magnest/blob/main/";

/** GitHub's heading anchor: lowercase, drop punctuation, spaces to dashes. */
export const slug = (text: string) =>
  text.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim().replace(/\s/g, "-");

/** README → docs HTML: anchors on headings, repo files linked on GitHub. */
export function docsHtml(readme: string): string {
  const html = marked.parse(readme, { gfm: true, async: false }) as string;
  return html
    .replace(/<h([1-6])>(.*?)<\/h\1>/g, (_, n, inner) => `<h${n} id="${slug(inner)}">${inner}</h${n}>`)
    .replace(
      /href="(?!https?:|#|mailto:)([^"]+\.(?:md|json|ts|yml|py)|LICENSE)"/g,
      (_, p) => `href="${BLOB}${p}"`,
    );
}

const DOCS_CSS = `
  .doc { max-width: 860px; margin: 48px auto 0; }
  .doc h1, .doc h2, .doc h3 { color: var(--white); scroll-margin-top: 72px; }
  .doc h2 { margin-top: 56px; padding-top: 16px; border-top: 1px solid var(--line); }
  .doc img { max-width: 100%; height: auto; }
  .doc table { border-collapse: collapse; display: block; overflow-x: auto; margin: 16px 0; font-size: 14px; }
  .doc th, .doc td { border: 1px solid var(--line); padding: 6px 10px; text-align: left; vertical-align: top; }
  .doc th { background: var(--panel); }
  .doc blockquote { margin: 16px 0; padding: 4px 16px; border-left: 3px solid var(--indigo); color: var(--dim); }
`;

function page(layout: string, o: { title: string; content: string; css?: string; active: "home" | "docs" }) {
  return layout.replace("{{title}}", o.title).replace("{{css}}", o.css ?? "")
    .replace("{{nav-home}}", o.active === "home" ? 'aria-current="page"' : "")
    .replace("{{nav-docs}}", o.active === "docs" ? 'aria-current="page"' : "")
    .replace("{{content}}", o.content);
}

export async function build(out: string) {
  const layout = await Deno.readTextFile(join(ROOT, "site/layout.html"));
  await Deno.mkdir(join(out, "assets"), { recursive: true });
  for (const f of ["banner.svg", "terminal.svg", "logo.svg", "logo.png"]) {
    await copy(join(ROOT, "assets", f), join(out, "assets", f), { overwrite: true });
  }
  const home = await Deno.readTextFile(join(ROOT, "site/index.html"));
  await Deno.writeTextFile(
    join(out, "index.html"),
    page(layout, { title: "magnest", content: home, active: "home" }),
  );
  const docs = docsHtml(await Deno.readTextFile(join(ROOT, "README.md")));
  await Deno.writeTextFile(
    join(out, "docs.html"),
    page(layout, {
      title: "magnest docs",
      content: `<article class="doc">${docs}</article>`,
      css: DOCS_CSS,
      active: "docs",
    }),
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
