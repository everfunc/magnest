import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { formula, LAUNCHER, platformName, TARGETS, wrapperPackage } from "./dist.ts";

Deno.test("wrapper depends on every platform package at the same version", () => {
  const w = wrapperPackage("1.2.3");
  assertEquals(Object.keys(w.optionalDependencies).sort(), TARGETS.map(platformName).sort());
  assert(Object.values(w.optionalDependencies).every((v) => v === "1.2.3"));
  assertEquals(w.bin, { magnest: "bin/magnest.js", mgn: "bin/magnest.js" });
});

Deno.test("launcher resolves the package named after node's platform-arch", () => {
  // process.platform/arch values: darwin|linux|win32, arm64|x64 — the same strings the packages use
  assert(LAUNCHER.includes('"@everfunc/magnest-" + process.platform + "-" + process.arch'));
  assert(
    TARGETS.every((t) => ["darwin", "linux", "win32"].includes(t.os) && ["arm64", "x64"].includes(t.cpu)),
  );
});

Deno.test("formula has a url and sha for each unix target", () => {
  const sha = Object.fromEntries(TARGETS.map((t) => [t.target, t.target.slice(0, 6).padEnd(64, "0")]));
  const f = formula("1.2.3", sha);
  for (const t of TARGETS.filter((t) => t.os !== "win32")) {
    assert(f.includes(`releases/download/v1.2.3/magnest-${t.target}.tar.gz`), t.target);
    assert(f.includes(sha[t.target]));
  }
  assert(f.includes('bin.install_symlink "magnest" => "mgn"'));
});

Deno.test("dist.ts npm writes one package per platform plus the wrapper", async () => {
  const dist = await Deno.makeTempDir();
  for (const t of TARGETS) {
    await Deno.mkdir(join(dist, t.target));
    await Deno.writeTextFile(join(dist, t.target, t.os === "win32" ? "magnest.exe" : "magnest"), "bin");
  }
  const p = new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", new URL("./dist.ts", import.meta.url).pathname, "npm", "1.2.3", dist],
  });
  assertEquals((await p.output()).code, 0);
  const wrapper = JSON.parse(await Deno.readTextFile(join(dist, "npm/magnest/package.json")));
  assertEquals(wrapper.version, "1.2.3");
  await Deno.stat(join(dist, "npm/magnest/bin/magnest.js"));
  const win = JSON.parse(await Deno.readTextFile(join(dist, "npm/magnest-win32-x64/package.json")));
  assertEquals([win.os, win.cpu, win.files], [["win32"], ["x64"], ["bin/magnest.exe"]]);
  await Deno.stat(join(dist, "npm/magnest-darwin-arm64/bin/magnest"));
});
