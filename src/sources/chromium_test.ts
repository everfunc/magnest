import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { readChromium } from "./chromium.ts";
import type { ChromiumCfg } from "../hubconfig.ts";

const cfg = (path: string, names = true): ChromiumCfg => ({
  type: "chromium-bookmarks",
  path,
  profiles: [
    { dir: "Default", ...(names ? { name: "Work" } : {}), label: "chrome:work", scope: "work" },
    { dir: "Profile 1", ...(names ? { name: "Personal" } : {}), label: "chrome:personal", scope: "personal" },
    { dir: "Profile 9", label: "chrome:acme", scope: "acme" },
  ],
});

const bookmarks = (children: unknown[]) =>
  JSON.stringify({
    roots: {
      bookmark_bar: { type: "folder", name: "Bookmarks Bar", children },
      other: { type: "folder", name: "Other", children: [] },
    },
  });

async function fixture(names: Record<string, string>): Promise<string> {
  const dir = await Deno.makeTempDir();
  const info: Record<string, { name: string }> = {};
  for (const [d, n] of Object.entries(names)) info[d] = { name: n };
  await Deno.writeTextFile(join(dir, "Local State"), JSON.stringify({ profile: { info_cache: info } }));
  await Deno.mkdir(join(dir, "Default"));
  await Deno.writeTextFile(
    join(dir, "Default", "Bookmarks"),
    bookmarks([
      {
        type: "folder",
        name: "Hub",
        children: [{
          type: "folder",
          name: "ui package",
          children: [{ type: "url", name: "Magic UI", url: "https://magicui.design/?utm_source=x" }],
        }],
      },
      { type: "url", name: "Settings", url: "chrome://settings" },
    ]),
  );
  await Deno.mkdir(join(dir, "Profile 1"));
  await Deno.writeTextFile(
    join(dir, "Profile 1", "Bookmarks"),
    bookmarks([{ type: "url", name: "Baserow", url: "https://github.com/baserow/baserow" }]),
  );
  return dir;
}

Deno.test("readChromium maps profiles to labels, scope and folder_hint", async () => {
  const dir = await fixture({ "Default": "Work", "Profile 1": "Personal" });
  const res = await readChromium(cfg(dir), {});
  const work = res.find((r) => r.label === "chrome:work")!;
  assertEquals(work.error, undefined);
  assertEquals(work.items.length, 1);
  assertEquals(work.items[0].canonical, "https://magicui.design");
  assertEquals(work.items[0].scope, "work");
  assertEquals(work.items[0].folder_hint, "Hub/ui package");
  assertEquals(work.items[0].title, "Magic UI");
  const me = res.find((r) => r.label === "chrome:personal")!;
  assertEquals(me.items[0].scope, "personal");
  assertEquals(me.items[0].seen_in, ["chrome:personal"]);
});

Deno.test("readChromium reports profile name mismatch instead of guessing", async () => {
  const dir = await fixture({ "Default": "Other", "Profile 1": "Personal" });
  const res = await readChromium(cfg(dir), {});
  const work = res.find((r) => r.label === "chrome:work")!;
  assert(work.error?.includes("profile name mismatch"));
  assertEquals(work.items, []);
});

Deno.test("chromium_corrupt_json_reports_error", async () => {
  const dir = await fixture({ "Default": "Work", "Profile 1": "Personal" });
  await Deno.writeTextFile(join(dir, "Profile 1", "Bookmarks"), '{"roots": {"bookmark_bar": ');
  const res = await readChromium(cfg(dir), {});
  assert(res.find((r) => r.label === "chrome:personal")!.error);
  assertEquals(res.find((r) => r.label === "chrome:work")!.items.length, 1);
});

Deno.test("readChromium skips profile dirs that do not exist", async () => {
  const dir = await fixture({ "Default": "Work", "Profile 1": "Personal" });
  const res = await readChromium(cfg(dir), {});
  assertEquals(res.find((r) => r.label === "chrome:acme"), undefined);
});

Deno.test("readChromium without profile name skips the Local State check", async () => {
  const dir = await fixture({ "Default": "Renamed", "Profile 1": "Whatever" });
  const res = await readChromium(cfg(dir, false), {});
  assertEquals(res.filter((r) => r.error).length, 0);
});

Deno.test("readChromium resolves browser preset paths", async () => {
  const home = await Deno.makeTempDir();
  const dir = join(home, "Library/Application Support/Google/Chrome");
  await Deno.mkdir(dir, { recursive: true });
  const res = await readChromium(
    {
      type: "chromium-bookmarks",
      browser: "chrome",
      profiles: [{ dir: "Default", label: "c", scope: "personal" }],
    },
    { HOME: home },
    "darwin",
  );
  assertEquals(res, []); // preset dir exists, profile dir does not → skipped, no crash
});
