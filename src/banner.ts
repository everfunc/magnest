// The magnest mark: a magpie perched on sediment, scattered dots settling, a pixel wordmark.
// Everything is a pixel grid; the terminal draws two pixels per cell with half blocks.
// Redraw the bird by editing MAGPIE only: each character is one pixel, "." is empty.

export type ColorMode = "none" | "256" | "truecolor";
export type BannerOpts = { color: ColorMode; columns: number };
type Env = Record<string, string | undefined>;

/** Palette keys → hex. Wordmark rows 1..6 run teal → indigo; purple only tips the tail. */
export const PALETTE: Record<string, string> = {
  K: "#3a3f5c", // magpie black, lifted so it reads on a dark terminal
  W: "#f2f4f8", // white belly and shoulder
  B: "#3f8cff", // wing sheen
  T: "#2fd3c1", // tail teal
  G: "#5fcf8f", // tail green
  P: "#8a6cff", // tail tip
  L: "#a096ff", // falling dots
  a: "#2fd3c1",
  b: "#3fb0ff",
  c: "#2f7df0", // sediment, light to dense
  "1": "#2fd3c1",
  "2": "#2fc5d6",
  "3": "#3fb0ff",
  "4": "#3f9af5",
  "5": "#2f7df0",
  "6": "#2557c9",
};

export const MAGPIE = [
  "........................KKK.....",
  "......................KKKKKKK...",
  ".....................KKKKKKKKKK.",
  "....................KKKKKK......",
  "...................KKKKKK.......",
  "............KKKKKKKKKKKWW.......",
  "..........WWWWWKKKKKKKWWW.......",
  "........BBWWWWWBBKKKWWWWW.......",
  "......TTBBBBBBBBBBKKWWWWW.......",
  "....GGTTBBBBBBBBBKKKWWWW........",
  "..GGGT...........KKKKK..........",
  "PGG...............K..K..........",
  "P.................K..K..........",
];

const FONT: Record<string, string[]> = {
  M: ["X...X", "XX.XX", "X.X.X", "X...X", "X...X", "X...X"],
  A: [".XXX.", "X...X", "X...X", "XXXXX", "X...X", "X...X"],
  G: [".XXXX", "X....", "X.XXX", "X...X", "X...X", ".XXX."],
  N: ["X...X", "XX..X", "X.X.X", "X..XX", "X...X", "X...X"],
  E: ["XXXXX", "X....", "XXXX.", "X....", "X....", "XXXXX"],
  S: [".XXXX", "X....", ".XXX.", "....X", "....X", "XXXX."],
  T: ["XXXXX", "..X..", "..X..", "..X..", "..X..", "..X.."],
};

export type Grid = string[][];
const blank = (w: number, h: number): Grid => Array.from({ length: h }, () => Array(w).fill("."));

function stamp(g: Grid, art: string[], x0: number, y0: number) {
  art.forEach((row, y) => [...row].forEach((p, x) => p !== "." && (g[y0 + y][x0 + x] = p)));
}

/** MAGNEST, 41×6 pixels, one palette row per pixel row (vertical gradient). */
export function wordmark(g: Grid, x0: number, y0: number) {
  [..."MAGNEST"].forEach((ch, i) =>
    FONT[ch].forEach((row, y) =>
      [...row].forEach((p, x) => p === "X" && (g[y0 + y][x0 + i * 6 + x] = String(y + 1)))
    )
  );
}

/** Sediment: one row per layer, ordered dither so it thickens downward. */
export function sediment(g: Grid, x0: number, x1: number, y0: number, layers: [string, 1 | 2 | 4][]) {
  layers.forEach(([key, density], k) => {
    const y = y0 + k;
    for (let x = x0; x < x1; x++) {
      const on = density === 4 || (density === 2 ? (x + y) % 2 === 0 : (x + y) % 4 === 0);
      if (on) g[y][x] = key;
    }
  });
}

/** The full scene: 76×18 pixels (9 terminal rows). */
export function scene(): Grid {
  const g = blank(76, 18);
  for (const [x, y] of [[3, 0], [9, 1], [14, 0], [6, 3], [12, 2], [17, 4]]) g[y][x] = "L";
  g[5][11] = "T";
  stamp(g, MAGPIE, 0, 2);
  sediment(g, 0, 32, 15, [["a", 1], ["b", 2], ["c", 4]]);
  wordmark(g, 35, 5);
  return g;
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Nearest xterm-256 colour (6×6×6 cube or grey ramp). */
export function xterm256(h: string): number {
  const [r, g, b] = hex(h);
  const lv = [0, 95, 135, 175, 215, 255];
  const near = (v: number) => lv.reduce((bi, l, i) => Math.abs(l - v) < Math.abs(lv[bi] - v) ? i : bi, 0);
  const [ri, gi, bi] = [near(r), near(g), near(b)];
  const cube = 16 + 36 * ri + 6 * gi + bi;
  const grey = Math.min(23, Math.max(0, Math.round(((r + g + b) / 3 - 8) / 10)));
  const d = (x: number[]) => (x[0] - r) ** 2 + (x[1] - g) ** 2 + (x[2] - b) ** 2;
  const gv = 8 + grey * 10;
  return d([lv[ri], lv[gi], lv[bi]]) <= d([gv, gv, gv]) ? cube : 232 + grey;
}

function sgr(mode: ColorMode, fg?: string, bg?: string): string {
  const one = (h: string, layer: 38 | 48) =>
    mode === "truecolor" ? `\x1b[${layer};2;${hex(h).join(";")}m` : `\x1b[${layer};5;${xterm256(h)}m`;
  return (fg ? one(fg, 38) : "") + (bg ? one(bg, 48) : "");
}

/** Half-block lines; colour lines end with a reset so nothing bleeds into the next output. */
export function render(g: Grid, mode: ColorMode): string[] {
  const lines: string[] = [];
  for (let y = 0; y < g.length; y += 2) {
    let out = "", last = "";
    for (let x = 0; x < g[0].length; x++) {
      const t = g[y][x], b = g[y + 1]?.[x] ?? ".";
      const [ch, fg, bg] = t === "." && b === "."
        ? [" ", "", ""]
        : b === "."
        ? ["▀", PALETTE[t], ""]
        : t === "."
        ? ["▄", PALETTE[b], ""]
        : t === b || mode === "none"
        ? ["█", PALETTE[t], ""]
        : ["▀", PALETTE[t], PALETTE[b]];
      if (mode === "none") {
        out += ch;
        continue;
      }
      const code = ch === " " ? "\x1b[0m" : "\x1b[0m" + sgr(mode, fg, bg || undefined);
      if (code !== last) out += code, last = code;
      out += ch;
    }
    out = out.replace(/(\x1b\[0m)?\s+$/, "");
    lines.push(mode === "none" ? out : out + "\x1b[0m");
  }
  return lines;
}

const TAGLINE = "collect · catalog · look up";

/** Full scene from 76 columns, wordmark from 41, one line below that; plain blocks without colour. */
export function banner(o: BannerOpts): string {
  if (o.color === "none" || (o.columns >= 41 && o.columns < 76)) {
    const g = blank(41, 6);
    wordmark(g, 0, 0);
    return render(g, o.color).join("\n");
  }
  if (o.columns < 41) return `${sgr(o.color, PALETTE["1"])}◆\x1b[0m magnest  ${TAGLINE}`;
  const lines = render(scene(), o.color);
  const row = 7; // text row beside the top sediment layer
  lines[row] += " ".repeat(35 - visibleLength(lines[row])) + TAGLINE + "\x1b[0m";
  return lines.join("\n");
}

const visibleLength = (s: string) => [...s.replace(/\x1b\[[0-9;]*m/g, "")].length;

/** Colour from NO_COLOR / FORCE_COLOR / TTY, depth from COLORTERM, width from the terminal or COLUMNS. */
export function bannerOpts(env: Env, isTTY: boolean, columns: number | undefined): BannerOpts {
  const force = env.FORCE_COLOR;
  const on = env.NO_COLOR ? false : force !== undefined && force !== "" ? force !== "0" : isTTY;
  const deep = /^(truecolor|24bit)$/i.test(env.COLORTERM ?? "");
  return {
    color: on ? (deep ? "truecolor" : "256") : "none",
    columns: columns ?? (Number(env.COLUMNS) || 80),
  };
}
