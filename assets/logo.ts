// Logo assets from the same pixel grid as the terminal banner (src/banner.ts).
//   deno run -A assets/logo.ts   → assets/logo.svg, assets/logo.png (avatar), assets/banner.svg (README header)
import { dirname, fromFileUrl, join } from "@std/path";
import { type Grid, MAGPIE, PALETTE, scene, sediment } from "../src/banner.ts";

const HERE = dirname(fromFileUrl(import.meta.url));
const BG = "#14122b";

/** Square avatar: falling dots, the magpie, twelve sediment rows thickening downward. */
export function avatar(): Grid {
  const n = 36;
  const g: Grid = Array.from({ length: n }, () => Array(n).fill("."));
  for (const [x, y] of [[6, 2], [14, 1], [22, 3], [29, 1], [10, 6], [19, 5], [26, 7], [4, 9]]) g[y][x] = "L";
  g[8][16] = "T";
  MAGPIE.forEach((row, y) => [...row].forEach((p, x) => p !== "." && (g[11 + y][2 + x] = p)));
  sediment(g, 0, n, 24, [
    ["a", 1],
    ["a", 1],
    ["a", 2],
    ["b", 2],
    ["b", 2],
    ["b", 4],
    ["c", 2],
    ["c", 4],
    ["c", 4],
    ["6", 2],
    ["6", 4],
    ["6", 4],
  ]);
  return g;
}

/** One <rect> per horizontal run of a colour. */
export function svg(g: Grid, px: number, extra = ""): string {
  const w = g[0].length * px, h = g.length * px, rects: string[] = [];
  g.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const k = row[x];
      let e = x;
      while (e < row.length && row[e] === k) e++;
      if (k !== ".") {
        rects.push(
          `<rect x="${x * px}" y="${y * px}" width="${(e - x) * px}" height="${px}" fill="${PALETTE[k]}"/>`,
        );
      }
      x = e;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" role="img" aria-label="magnest: a magpie perched on sediment">
<rect width="${w}" height="${h}" fill="${BG}"/>
${rects.join("\n")}
${extra}</svg>
`;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Minimal RGB PNG, each grid pixel scaled to px×px. */
export async function png(g: Grid, px: number): Promise<Uint8Array> {
  const w = g[0].length * px, h = g.length * px;
  const raw = new Uint8Array(h * (1 + w * 3));
  const rgb = (k: string) => [1, 3, 5].map((i) => parseInt((PALETTE[k] ?? BG).slice(i, i + 2), 16));
  for (let y = 0; y < h; y++) {
    const o = y * (1 + w * 3); // filter byte 0
    for (let x = 0; x < w; x++) raw.set(rgb(g[Math.floor(y / px)][Math.floor(x / px)]), o + 1 + x * 3);
  }
  const z = new Uint8Array(
    await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer(),
  );
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, w), v.setUint32(4, h), ihdr.set([8, 2, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", z),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
}

if (import.meta.main) {
  const a = avatar();
  await Deno.writeTextFile(join(HERE, "logo.svg"), svg(a, 16));
  await Deno.writeFile(join(HERE, "logo.png"), await png(a, 16));
  const s = scene(), px = 10;
  const tag = `<text x="${35 * px}" y="${
    15.6 * px
  }" fill="#eef1f7" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="${
    1.5 * px
  }">collect · catalog · look up</text>\n`;
  await Deno.writeTextFile(join(HERE, "banner.svg"), svg(s, px, tag));
  console.log("assets/logo.svg, assets/logo.png (576×576), assets/banner.svg");
}
