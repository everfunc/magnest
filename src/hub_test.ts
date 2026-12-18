import { assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import { expandHome, loadUserConfig, resolveHub, userConfigPath } from "./hub.ts";

async function env() {
  const home = await Deno.makeTempDir();
  return { HOME: home } as Record<string, string | undefined>;
}

async function writeUserConfig(e: Record<string, string | undefined>, text: string) {
  const p = userConfigPath(e);
  await Deno.mkdir(join(p, ".."), { recursive: true });
  await Deno.writeTextFile(p, text);
}

Deno.test("userConfigPath honors XDG_CONFIG_HOME", async () => {
  const e = await env();
  assertEquals(userConfigPath(e), join(e.HOME!, ".config", "magnest", "config.yaml"));
  assertEquals(userConfigPath({ ...e, XDG_CONFIG_HOME: "/x" }), "/x/magnest/config.yaml");
});

Deno.test("expandHome", () => {
  assertEquals(expandHome("~/a", { HOME: "/h" }), "/h/a");
  assertEquals(expandHome("/abs", { HOME: "/h" }), "/abs");
});

Deno.test("loadUserConfig missing file is empty", async () => {
  assertEquals(await loadUserConfig(await env()), {});
});

Deno.test("resolveHub priority: flag > env > user config > cwd", async () => {
  const e = await env();
  const cwd = await Deno.makeTempDir();
  await Deno.writeTextFile(join(cwd, "magnest.yaml"), "version: 1\n");
  await writeUserConfig(e, "default_hub: ~/hubs/main\n");
  assertEquals(await resolveHub({ flag: "/f", env: { ...e, MAGNEST_HUB: "/e" }, cwd }), "/f");
  assertEquals(await resolveHub({ env: { ...e, MAGNEST_HUB: "/e" }, cwd }), "/e");
  assertEquals(await resolveHub({ env: e, cwd }), join(e.HOME!, "hubs/main"));
  const e2 = await env();
  assertEquals(await resolveHub({ env: e2, cwd }), cwd);
});

Deno.test("resolveHub without any hub points to magnest init", async () => {
  const e = await env();
  const cwd = await Deno.makeTempDir();
  await assertRejects(() => resolveHub({ env: e, cwd }), Error, "magnest init");
});
