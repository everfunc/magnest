import { assert, assertEquals } from "@std/assert";
import { banner, bannerOpts } from "./banner.ts";

const ESC = "\x1b[";
// deno-lint-ignore no-control-regex
const visible = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const width = (s: string) => Math.max(...s.split("\n").map((l) => [...visible(l)].length));

Deno.test("plain banner is the wordmark in blocks, no escape codes", () => {
  const b = banner({ color: "none", columns: 120 });
  assert(!b.includes(ESC));
  assert(/[▀▄█]/.test(b));
  assertEquals(b.split("\n").length, 3);
  assertEquals(width(b), 41);
});

Deno.test("wide colour terminal gets the full scene: magpie, sediment, wordmark, tagline", () => {
  const b = banner({ color: "truecolor", columns: 100 });
  assert(b.includes(`${ESC}38;2;`) && b.includes(`${ESC}48;2;`));
  assert(visible(b).includes("collect · catalog · look up"));
  assertEquals(b.split("\n").length, 9);
  assert(width(b) <= 76, `width ${width(b)}`);
  for (const line of b.split("\n")) if (line.includes(ESC)) assert(line.endsWith(`${ESC}0m`));
});

Deno.test("wordmark runs teal at the top to indigo at the bottom", () => {
  const rows = banner({ color: "truecolor", columns: 60 }).split("\n");
  assert(rows[0].includes("38;2;47;211;193")); // teal #2fd3c1
  assert(rows.at(-1)!.includes("38;2;37;87;201")); // indigo #2557c9
});

Deno.test("256-colour terminal gets xterm palette codes only", () => {
  const b = banner({ color: "256", columns: 100 });
  assert(b.includes(`${ESC}38;5;`));
  assert(!b.includes(`${ESC}38;2;`));
});

Deno.test("narrow terminal drops the scene, keeps the wordmark", () => {
  const b = banner({ color: "truecolor", columns: 60 });
  assertEquals(b.split("\n").length, 3);
  assert(width(b) <= 41);
});

Deno.test("very narrow terminal gets one line", () => {
  const b = banner({ color: "truecolor", columns: 30 });
  assertEquals(b.split("\n").length, 1);
  assert(visible(b).includes("magnest"));
});

Deno.test("bannerOpts: NO_COLOR, FORCE_COLOR, COLORTERM, width", () => {
  assertEquals(bannerOpts({ NO_COLOR: "1" }, true, 100).color, "none");
  assertEquals(bannerOpts({ NO_COLOR: "" }, true, 100).color, "256"); // empty NO_COLOR is unset (no-color.org)
  assertEquals(bannerOpts({}, false, 100).color, "none");
  assertEquals(bannerOpts({ FORCE_COLOR: "1" }, false, 100).color, "256");
  assertEquals(bannerOpts({ FORCE_COLOR: "0" }, true, 100).color, "none");
  assertEquals(bannerOpts({ COLORTERM: "truecolor" }, true, 100).color, "truecolor");
  assertEquals(bannerOpts({ COLORTERM: "24bit" }, true, 100).color, "truecolor");
  assertEquals(bannerOpts({ COLUMNS: "50" }, false, undefined).columns, 50);
  assertEquals(bannerOpts({}, false, undefined).columns, 80);
});

Deno.test("plain wordmark keeps full blocks where the gradient changes colour", () => {
  assertEquals(
    banner({ color: "none", columns: 120 }).split("\n")[0],
    "█▄ ▄█ ▄▀▀▀▄ ▄▀▀▀▀ █▄  █ █▀▀▀▀ ▄▀▀▀▀ ▀▀█▀▀",
  );
});

Deno.test("no colour on a narrow terminal still gets one short line", () => {
  const b = banner({ color: "none", columns: 30 });
  assertEquals(b.split("\n").length, 1);
  assert(!b.includes(ESC));
  assert(width(b) <= 30);
});

Deno.test("one-line banner never wraps", () => {
  for (const columns of [12, 30, 40]) {
    assert(width(banner({ color: "256", columns })) <= columns, `${columns}`);
  }
});

Deno.test("bannerOpts: zero width is unknown, dumb terminals and empty FORCE_COLOR", () => {
  assertEquals(bannerOpts({ COLUMNS: "90" }, true, 0).columns, 90);
  assertEquals(bannerOpts({ TERM: "dumb" }, true, 100).color, "none");
  assertEquals(bannerOpts({ FORCE_COLOR: "" }, false, 100).color, "256"); // empty FORCE_COLOR forces on (supports-color)
  assertEquals(bannerOpts({ FORCE_COLOR: "false" }, true, 100).color, "none");
  assertEquals(bannerOpts({ FORCE_COLOR: "3" }, false, 100).color, "truecolor");
});

Deno.test("colour codes change only when the colour does", () => {
  const sediment = banner({ color: "truecolor", columns: 100 }).split("\n")[8];
  assert(sediment.length < 900, `${sediment.length} bytes`);
});
