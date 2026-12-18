import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { readLocalRepos } from "./local_repos.ts";
import { denoRunner } from "./types.ts";
import type { LocalReposCfg } from "../hubconfig.ts";

async function git(dir: string, ...args: string[]) {
  const r = await denoRunner("git", ["-C", dir, ...args]);
  if (r.code !== 0) throw new Error(r.stderr);
}

async function repo(path: string, remote?: string, readme?: string) {
  await Deno.mkdir(path, { recursive: true });
  await git(path, "init", "-q");
  if (remote) await git(path, "remote", "add", "origin", remote);
  if (readme) await Deno.writeTextFile(join(path, "README.md"), readme);
}

const cfg = (root: string, depth = 3): LocalReposCfg => ({
  type: "local-repos",
  roots: [{ label: "ws", path: root, depth, scope: "personal" }],
  exclude: ["node_modules"],
});

Deno.test("readLocalRepos: remote → https canonical, no remote → local: id", async () => {
  const root = await Deno.makeTempDir();
  await repo(join(root, "x", "withremote"), "git@github.com:A/B.git", "# B\n\nThe B tool for things.\n");
  await repo(join(root, "x", "y"));
  const [res] = await readLocalRepos(cfg(root), denoRunner);
  assertEquals(res.label, "repo:ws");
  const byCanon = Object.fromEntries(res.items.map((i) => [i.canonical, i]));
  assert(byCanon["https://github.com/a/b"]);
  assertEquals(byCanon["https://github.com/a/b"].path, join(root, "x", "withremote"));
  assertEquals(byCanon["https://github.com/a/b"].local, true);
  assertEquals(byCanon["https://github.com/a/b"].note, "The B tool for things.");
  assert(byCanon["local:ws/x/y"]);
  assertEquals(byCanon["local:ws/x/y"].seen_in, ["repo:ws"]);
});

Deno.test("readLocalRepos respects depth, exclude and does not enter repos", async () => {
  const root = await Deno.makeTempDir();
  await repo(join(root, "a"));
  await repo(join(root, "a", "nested")); // inside a repo → ignored
  await repo(join(root, "node_modules", "dep"));
  await repo(join(root, "d1", "d2", "d3", "deep"));
  const [res] = await readLocalRepos(cfg(root, 3), denoRunner);
  assertEquals(res.items.map((i) => i.canonical).sort(), ["local:ws/a"]);
});

Deno.test("readLocalRepos missing root reports error", async () => {
  const [res] = await readLocalRepos(cfg("/nonexistent/root"), denoRunner);
  assert(res.error);
});
