import { assert, assertEquals } from "@std/assert";
import { COMMANDS, usage } from "./usage.ts";

const longest = (s: string) => Math.max(...s.split("\n").map((l) => [...l].length));
const flat = (s: string) => s.replace(/\s+/g, " ");

Deno.test("usage keeps command and description on one line when wide", () => {
  const u = usage(140);
  assert(/^ {2}magnest where \[--all\] +print the active hub/m.test(u), u);
  assert(longest(u) <= 140);
});

for (const cols of [100, 80, 60, 44, 30]) {
  Deno.test(`usage fits ${cols} columns and loses no words`, () => {
    const u = usage(cols);
    assert(longest(u) <= cols, `${longest(u)} > ${cols}\n${u}`);
    for (const [cmd, desc] of COMMANDS) {
      assert(flat(u).includes(flat(cmd)), cmd);
      assert(flat(u).includes(flat(desc)), desc);
    }
  });
}

Deno.test("narrow usage puts the description under its command, indented", () => {
  const lines = usage(50).split("\n");
  const i = lines.findIndex((l) => l === "  magnest where [--all]");
  assert(i > 0, lines.join("\n"));
  assertEquals(lines[i + 1].startsWith("      print the active hub"), true, lines[i + 1]);
});
