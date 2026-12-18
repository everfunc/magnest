import { assert, assertEquals } from "@std/assert";
import { banner } from "./banner.ts";

const ESC = "\x1b[";

Deno.test("plain banner is pixel blocks only, no escape codes", () => {
  const b = banner(false);
  assert(!b.includes(ESC));
  assert(/[▀▄█]/.test(b));
  assertEquals(b.split("\n").length, 3); // 6-pixel font in half blocks
});

Deno.test("colour banner paints a few truecolor colours and resets", () => {
  const b = banner(true);
  assert(b.includes(`${ESC}48;2;`)); // indigo background
  assert(b.includes(`${ESC}38;2;`)); // yellow letters
  assert(b.endsWith(`${ESC}0m`));
  assertEquals(b.split("\n").length, 5); // dither rows above and below
});

Deno.test("banner fits 50 columns", () => {
  const width = Math.max(...banner(false).split("\n").map((l) => [...l].length));
  assert(width <= 50, `width ${width}`);
});
