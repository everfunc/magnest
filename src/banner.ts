// Low-res wordmark: a 5×6 pixel font drawn with half blocks (one cell = two square pixels),
// three colours like an old video game. Plain blocks when colour is off.

const FONT: Record<string, string[]> = {
  M: ["X...X", "XX.XX", "X.X.X", "X...X", "X...X", "X...X"],
  A: [".XXX.", "X...X", "X...X", "XXXXX", "X...X", "X...X"],
  G: [".XXXX", "X....", "X.XXX", "X...X", "X...X", ".XXX."],
  N: ["X...X", "XX..X", "X.X.X", "X..XX", "X...X", "X...X"],
  E: ["XXXXX", "X....", "XXXX.", "X....", "X....", "XXXXX"],
  S: [".XXXX", "X....", ".XXX.", "....X", "....X", "XXXX."],
  T: ["XXXXX", "..X..", "..X..", "..X..", "..X..", "..X.."],
};

const rgb = (r: number, g: number, b: number) => `${r};${g};${b}`;
const BG = rgb(43, 35, 214); // indigo
const INK = rgb(255, 200, 30); // sun yellow
const MIST = rgb(160, 150, 255); // lavender dither

function pixels(word: string): boolean[][] {
  return FONT.M.map((_, y) =>
    [...word].flatMap((ch, i) => [...(i ? "." : ""), ...FONT[ch][y]].map((p) => p === "X"))
  );
}

/** The MAGNEST wordmark; `color` adds the indigo panel and dither rows (truecolor ANSI). */
export function banner(color: boolean, word = "MAGNEST"): string {
  const px = pixels(word);
  const lines: string[] = [];
  for (let y = 0; y < px.length; y += 2) {
    lines.push(
      px[y].map((top, x) => {
        const bot = px[y + 1][x];
        return top && bot ? "█" : top ? "▀" : bot ? "▄" : " ";
      }).join(""),
    );
  }
  if (!color) return lines.join("\n");
  const w = lines[0].length + 2;
  const dither = (shift: number, fg: string) =>
    `\x1b[48;2;${BG}m\x1b[38;2;${fg}m` +
    Array.from({ length: w }, (_, x) => ((x + shift) % 3 === 0 ? "▄" : " ")).join("") + "\x1b[0m";
  const body = lines.map((l) => `\x1b[48;2;${BG}m\x1b[38;2;${INK}m ${l} \x1b[0m`);
  return [dither(0, MIST), ...body, dither(1, INK)].join("\n");
}
