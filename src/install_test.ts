import { assert, assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import { installSkills, launchdPlist, pathCheck, scheduleLabel, selfExec, systemdUnits } from "./install.ts";
import type { HubConfig } from "./hubconfig.ts";

async function repoWithSkills() {
  const repo = await Deno.makeTempDir();
  for (const n of ["catalog", "lookup"]) {
    await Deno.mkdir(join(repo, "skills", n), { recursive: true });
    await Deno.writeTextFile(join(repo, "skills", n, "SKILL.md"), `---\nname: magnest-${n}\n---\n`);
  }
  return repo;
}

Deno.test("installSkills installs magnest-<name> in both dirs and is repeatable", async () => {
  const repo = await repoWithSkills();
  const home = await Deno.makeTempDir();
  const done = await installSkills(repo, ["claude", "codex"], false, home);
  assertEquals(done.length, 4);
  for (const base of [".claude/skills", ".agents/skills"]) {
    const p = join(home, base, "magnest-lookup");
    assert((await Deno.lstat(p)).isSymlink);
    assertEquals(await Deno.realPath(p), await Deno.realPath(join(repo, "skills", "lookup")));
  }
  assertEquals((await installSkills(repo, ["claude"], false, home)).length, 2);
});

Deno.test("installSkills --copy writes real dirs with the .magnest marker", async () => {
  const repo = await repoWithSkills();
  const home = await Deno.makeTempDir();
  await installSkills(repo, ["codex"], true, home);
  const p = join(home, ".agents/skills/magnest-catalog");
  assertEquals((await Deno.lstat(p)).isDirectory, true);
  await Deno.stat(join(p, "SKILL.md"));
  await Deno.stat(join(p, ".magnest"));
  await installSkills(repo, ["codex"], true, home); // a copy we made is ours to replace
});

Deno.test("install_skills_refuses_foreign_dir", async () => {
  const repo = await repoWithSkills();
  const home = await Deno.makeTempDir();
  await Deno.mkdir(join(home, ".claude/skills/magnest-catalog"), { recursive: true });
  await Deno.writeTextFile(join(home, ".claude/skills/magnest-catalog/SKILL.md"), "someone else's");
  await assertRejects(() => installSkills(repo, ["claude"], false, home), Error, "not installed by magnest");
  assertEquals(
    await Deno.readTextFile(join(home, ".claude/skills/magnest-catalog/SKILL.md")),
    "someone else's",
  );
});

Deno.test("install_skills_replaces_dangling_own_symlink", async () => {
  const repo = await repoWithSkills();
  const home = await Deno.makeTempDir();
  await Deno.mkdir(join(home, ".claude/skills"), { recursive: true });
  await Deno.symlink("/gone/old-clone/skills/lookup", join(home, ".claude/skills/magnest-lookup"));
  await installSkills(repo, ["claude"], false, home);
  assertEquals(
    await Deno.realPath(join(home, ".claude/skills/magnest-lookup")),
    await Deno.realPath(join(repo, "skills", "lookup")),
  );
});

Deno.test("install_skills_refuses_symlink_to_other_skill", async () => {
  const repo = await repoWithSkills();
  const home = await Deno.makeTempDir();
  await Deno.mkdir(join(home, ".claude/skills"), { recursive: true });
  await Deno.symlink("/x/skills/other", join(home, ".claude/skills/magnest-lookup"));
  await assertRejects(() => installSkills(repo, ["claude"], false, home), Error, "not installed by magnest");
  assertEquals(await Deno.readLink(join(home, ".claude/skills/magnest-lookup")), "/x/skills/other");
});

const cfg = { name: "refs" } as HubConfig;

Deno.test("launchd plist carries label, hub, log path and PATH", () => {
  const plist = launchdPlist({
    label: scheduleLabel(cfg),
    hub: "/h/refs",
    hour: 7,
    home: "/Users/a",
    exec: ["/bin/deno", "run", "-A", "/repo/main.ts", "collect"],
    path: "/bin:/usr/bin",
  });
  assertEquals(scheduleLabel(cfg), "dev.magnest.refs");
  for (
    const s of [
      "dev.magnest.refs",
      "<string>/h/refs</string>",
      "/Users/a/Library/Logs/magnest/refs.log",
      "<integer>7</integer>",
      "<string>/bin:/usr/bin</string>",
      "<string>collect</string>",
    ]
  ) {
    assert(plist.includes(s), s);
  }
});

Deno.test("systemd units run collect for the hub", () => {
  const { service, timer } = systemdUnits({
    name: "refs",
    hub: "/h/refs",
    hour: 9,
    exec: ["/bin/deno", "run", "-A", "/r/main.ts", "collect"],
  });
  assert(service.includes("Environment=MAGNEST_HUB=/h/refs"));
  assert(service.includes("ExecStart=/bin/deno run -A /r/main.ts collect"));
  assert(timer.includes("OnCalendar=*-*-* 09:00:00"));
  assert(timer.includes("Persistent=true"));
});

Deno.test("pathCheck finds magnest on PATH", async () => {
  const bin = await Deno.makeTempDir();
  await Deno.writeTextFile(join(bin, "magnest"), "#!/bin/sh\n");
  const r = await pathCheck({ HOME: "/h", PATH: `/usr/bin:${bin}` });
  assertEquals(r, { ok: true, msg: join(bin, "magnest") });
});

Deno.test("pathCheck says which line to add for the user's shell", async () => {
  const home = await Deno.makeTempDir();
  const zsh = await pathCheck({ HOME: home, PATH: "/usr/bin", SHELL: "/bin/zsh" });
  assertEquals(zsh.ok, false);
  assert(zsh.msg.includes(`echo 'export PATH="$HOME/.deno/bin:$PATH"' >> ~/.zshrc`), zsh.msg);
  const bash = await pathCheck({ HOME: home, PATH: "/usr/bin", SHELL: "/usr/bin/bash" });
  assert(bash.msg.includes(">> ~/.bashrc"), bash.msg);
  const fish = await pathCheck({ HOME: home, PATH: "/usr/bin", SHELL: "/opt/homebrew/bin/fish" });
  assert(fish.msg.includes("fish_add_path $HOME/.deno/bin"), fish.msg);
  const root = await pathCheck({
    HOME: home,
    PATH: "/usr/bin",
    SHELL: "/bin/zsh",
    DENO_INSTALL_ROOT: "/opt/deno",
  });
  assert(root.msg.includes('export PATH="/opt/deno/bin:$PATH"'), root.msg);
});

Deno.test("selfExec runs main.ts from source, the binary itself when compiled", () => {
  const src = selfExec("/x/deno", false);
  assertEquals([src[0], src[1], src[2]], ["/x/deno", "run", "-A"]);
  assert(src[3].endsWith("main.ts"));
  assertEquals(selfExec("/opt/m/node_modules/@everfunc/magnest-darwin-arm64/bin/magnest", true), [
    "/opt/m/node_modules/@everfunc/magnest-darwin-arm64/bin/magnest",
  ]);
  // Homebrew: the Cellar path changes on upgrade, the prefix bin link does not
  assertEquals(selfExec("/opt/homebrew/Cellar/magnest/0.1.0/bin/magnest", true), [
    "/opt/homebrew/bin/magnest",
  ]);
});

Deno.test("pathCheck points a downloaded binary at its own folder", async () => {
  const r = await pathCheck(
    { HOME: "/h", PATH: "/usr/bin", SHELL: "/bin/zsh" },
    true,
    "/h/tools/magnest/magnest",
  );
  assert(r.msg.includes('export PATH="$HOME/tools/magnest:$PATH"'), r.msg);
});
