import { assertAlmostEquals, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { depsOf, matchRule, noisyOr, type RuleSet, scanRepo, scoreTags } from "./tags.ts";

const rs = (rules: RuleSet["rules"]): RuleSet => ({ version: "t", accept: 0.6, candidate: 0.3, rules });

Deno.test("noisy-OR combines independent evidence and never exceeds 1", () => {
  assertAlmostEquals(noisyOr([0.55, 0.3]), 0.685, 1e-9);
  assertEquals(noisyOr([]), 0);
  assertAlmostEquals(noisyOr([0.9, 0.9, 0.9]), 0.999, 1e-9);
});

Deno.test("rule conditions: exact, prefix glob, numeric threshold with capture", () => {
  const sig = {
    flags: ["dep:@effect/platform", "dep:@effect/sql", "topic:iac"],
    nums: { "lang:TypeScript": 0.8, "lang:Shell": 0.01 },
  };
  assertEquals(matchRule("topic:iac", sig).length, 1);
  assertEquals(matchRule("dep:@effect/*", sig).length, 2);
  assertEquals(matchRule("lang:*>=0.2", sig), [{ capture: "TypeScript", evidence: "lang:TypeScript=0.8" }]);
  assertEquals(matchRule("dep:effect", sig), []);
});

Deno.test("thresholds split accepted / candidate / dropped; a glob rule votes once; topics without rules are unmapped", () => {
  const r = scoreTags(
    {
      flags: ["dep:@effect/a", "dep:@effect/b", "topic:iac", "topic:weird-topic"],
      nums: { "lang:TypeScript": 0.7 },
    },
    rs([
      { if: "dep:@effect/*", tag: "lib:effect", w: 0.5 },
      { if: "topic:iac", tag: "domain:infra", w: 0.4 },
      { if: "lang:*>=0.2", tag: "lang:{name}", w: 0.9 },
      { if: "topic:nope", tag: "domain:x", w: 0.9 },
    ]),
  );
  assertEquals(r.accepted, ["lang:typescript"]);
  // lib:effect would be 0.75 if each matched dep voted; one vote per rule keeps it at 0.5
  assertEquals(r.candidates.map((c) => [c.tag, c.score]), [["lib:effect", 0.5], ["domain:infra", 0.4]]);
  assertEquals(r.unmapped, ["weird-topic"]);
});

Deno.test("deps from manifests; devDependencies kept apart", () => {
  assertEquals(depsOf("package.json", '{"dependencies":{"effect":"3"},"devDependencies":{"vitest":"1"}}'), {
    deps: ["effect"],
    dev: ["vitest"],
  });
  assertEquals(depsOf("deno.json", '{"imports":{"a":"jsr:@std/path@1","b":"npm:ajv@8"}}').deps, [
    "@std/path",
    "ajv",
  ]);
  assertEquals(depsOf("go.mod", "module x\nrequire (\n\tgithub.com/a/b v1.2.0\n)\n").deps, [
    "github.com/a/b",
  ]);
  assertEquals(
    depsOf("pyproject.toml", '[project]\ndependencies = ["Django>=5", "celery[redis]"]\n').deps,
    ["django", "celery"],
  );
  assertEquals(depsOf("package.json", "{broken"), { deps: [], dev: [] });
});

Deno.test("monorepo: a dep counts as stack only from the root manifest or when common across packages", async () => {
  const d = await Deno.makeTempDir();
  await Deno.writeTextFile(join(d, "package.json"), '{"devDependencies":{"vitest":"1"}}');
  for (
    const [name, deps] of [
      ["core", '"effect":"3"'],
      ["sql", '"effect":"3"'],
      ["cli", '"effect":"3"'],
      ["react", '"effect":"3","react":"19"'],
    ]
  ) {
    await Deno.mkdir(join(d, "packages", name), { recursive: true });
    await Deno.writeTextFile(join(d, "packages", name, "package.json"), `{"dependencies":{${deps}}}`);
  }
  const s = await scanRepo(d);
  // react: 1 of 5 manifests (< DEP_SHARE) and not at the root → an integration, not the stack
  assertEquals(s.flags.sort(), ["dep:effect", "devdep:vitest"]);
});

Deno.test("scanRepo reads root fingerprints and skips example/docs manifests", async () => {
  const d = await Deno.makeTempDir();
  await Deno.writeTextFile(join(d, "wrangler.toml"), "");
  await Deno.writeTextFile(join(d, "package.json"), '{"dependencies":{"effect":"3"}}');
  await Deno.mkdir(join(d, "examples", "app"), { recursive: true });
  await Deno.writeTextFile(join(d, "examples", "app", "package.json"), '{"dependencies":{"react":"19"}}');
  const s = await scanRepo(d);
  assertEquals(s.flags.sort(), ["dep:effect", "file:wrangler.toml"]);
  assertEquals(s.nums["manifests:"], 1);
});

Deno.test("pnpm-workspace.yaml counts as a monorepo signal only when it lists packages", async () => {
  const single = await Deno.makeTempDir();
  await Deno.writeTextFile(join(single, "pnpm-workspace.yaml"), 'allowBuilds:\n  "@parcel/watcher": false\n');
  assertEquals((await scanRepo(single)).flags, []);
  const multi = await Deno.makeTempDir();
  await Deno.writeTextFile(join(multi, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  assertEquals((await scanRepo(multi)).flags, ["file:pnpm-workspace.yaml"]);
});
