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
  ".......................KKKKKK...",
  "......................KKKKK.....",
  ".....................KKKKK......",
  "...................WWKKKKK......",
  ".................WWWWWKKKKW.....",
  "...............BBWWWWKKKWWW.....",
  ".............BBBBBBBKKKWWWW.....",
  "...........TTBBBBBBBKKWWWW......",
  ".........GGTT.BBBBBKKKWWW.......",
  ".......GGGT........KKKK.........",
  ".....GGG...........K..K.........",
  "..PGGG.............K..K.........",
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
    let out = "", fgNow = "", bgNow = "";
    for (let x = 0; x < g[0].length; x++) {
      const t = g[y][x], b = g[y + 1]?.[x] ?? ".";
      let [ch, fg, bg] = t === "." && b === "."
        ? [" ", "", ""]
        : b === "."
        ? ["▀", PALETTE[t], ""]
        : t === "."
        ? ["▄", PALETTE[b], ""]
        : t === b || mode === "none"
        ? ["█", PALETTE[t], ""]
        : ["▀", PALETTE[t], PALETTE[b]];
      if (mode !== "none") {
        if (bg && fg !== fgNow && bg === fgNow) [ch, fg, bg] = ["▄", bg, fg]; // same pixels, fewer codes
        if (bgNow && !bg) out += "\x1b[49m", bgNow = ""; // a background never leaks into the next cell
        if (ch !== " " && fg !== fgNow) out += sgr(mode, fg), fgNow = fg;
        if (bg && bg !== bgNow) out += sgr(mode, undefined, bg), bgNow = bg;
      }
      out += ch;
    }
    out = out.trimEnd();
    lines.push(mode === "none" ? out : out + "\x1b[0m");
  }
  return lines;
}

const TAGLINE = "collect · catalog · look up";

/** Full scene from 76 columns, wordmark from 41, one line below that; plain blocks without colour. */
export function banner(o: BannerOpts): string {
  if (o.columns < 41) {
    const line = `magnest  ${TAGLINE}`.slice(0, Math.max(7, o.columns - 2)).trimEnd();
    return o.color === "none" ? `◆ ${line}` : `${sgr(o.color, PALETTE["1"])}◆\x1b[0m ${line}`;
  }
  if (o.color === "none" || o.columns < 76) {
    const g = blank(41, 6);
    wordmark(g, 0, 0);
    return render(g, o.color).join("\n");
  }
  const lines = render(scene(), o.color);
  const row = 7; // text row beside the top sediment layer
  lines[row] += " ".repeat(35 - visibleLength(lines[row])) + TAGLINE + "\x1b[0m";
  return lines.join("\n");
}

// deno-lint-ignore no-control-regex
const visibleLength = (s: string) => [...s.replace(/\x1b\[[0-9;]*m/g, "")].length;

/** Colour from NO_COLOR / FORCE_COLOR / TERM / TTY, depth from FORCE_COLOR=3 or COLORTERM, width from the terminal or COLUMNS. */
export function bannerOpts(env: Env, isTTY: boolean, columns: number | undefined): BannerOpts {
  const force = env.FORCE_COLOR;
  const forced = force === undefined ? undefined : !/^(0|false)$/i.test(force);
  const on = env.NO_COLOR ? false : forced ?? (isTTY && env.TERM !== "dumb");
  const deep = force === "3" || /^(truecolor|24bit)$/i.test(env.COLORTERM ?? "");
  return {
    color: on ? (deep ? "truecolor" : "256") : "none",
    columns: columns && columns > 0 ? columns : Number(env.COLUMNS) || 80,
  };
}
