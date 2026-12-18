import { assert, assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import { cloneRepo, parseRepoArg, readRegistry, removeRepo } from "./repos.ts";
import type { HubConfig } from "./hubconfig.ts";
import type { Runner } from "./sources/types.ts";

const cfg: HubConfig = {
  version: 1,
  name: "t",
  scopes: ["personal"],
  language: "en",
  vocab: {},
  internal: "_state/internal-domains.txt",
  sources: [],
};

async function hub(internal = "github.com/acme\n") {
  const h = await Deno.makeTempDir();
  await Deno.mkdir(join(h, "_state"));
  await Deno.writeTextFile(join(h, "_state", "internal-domains.txt"), internal);
  return h;
}

/** Fake git/gh/du: `git clone` creates a repo dir with a package.json; gh returns metadata. */
function fakeRunner(calls: string[][]): Runner {
  return async (cmd, args) => {
    calls.push([cmd, ...args]);
    const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
    if (cmd === "git" && args.includes("clone")) {
      const dest = args.at(-1)!;
      await Deno.mkdir(join(dest, ".git"), { recursive: true });
      await Deno.writeTextFile(join(dest, "package.json"), '{"dependencies":{"effect":"3"}}');
      await Deno.writeTextFile(join(dest, "wrangler.toml"), "");
      return ok();
    }
    if (cmd === "git" && args.includes("rev-parse")) {
      return ok(args.includes("--abbrev-ref") ? "main\n" : "abc1234def\n");
    }
    if (cmd === "git") return ok();
    if (cmd === "du") return ok("42\t/x\n");
    if (cmd === "gh" && args[1]?.endsWith("/languages")) return ok('{"TypeScript": 900, "Shell": 100}');
    if (cmd === "gh" && args[0] === "api") {
      return ok('{"description":"d","stargazers_count":5,"topics":["iac","odd"]}');
    }
    return { code: 1, stdout: "", stderr: "unexpected" };
  };
}

Deno.test("parseRepoArg accepts owner/repo and GitHub URLs only", () => {
  assertEquals(parseRepoArg("Alchemy-Run/Alchemy").key, "alchemy-run/alchemy");
  assertEquals(parseRepoArg("https://github.com/effect-ts/effect/tree/main").key, "effect-ts/effect");
  let err = "";
  try {
    parseRepoArg("https://gitlab.com/a/b");
  } catch (e) {
    err = (e as Error).message;
  }
  assert(err.includes("not a GitHub repo"));
});

Deno.test("clone refuses internal repos before running git, and fails closed without a list", async () => {
  const h = await hub();
  const calls: string[][] = [];
  await assertRejects(() => cloneRepo(h, cfg, "acme/secret", fakeRunner(calls)), Error, "internal");
  await Deno.remove(join(h, "_state", "internal-domains.txt"));
  await assertRejects(() => cloneRepo(h, cfg, "x/y", fakeRunner(calls)), Error, "fail closed");
  assertEquals(calls, []);
});

Deno.test("clone records the repo, tags it, mirrors tags to the card, queues when no card", async () => {
  const h = await hub();
  const calls: string[][] = [];
  const r = await cloneRepo(h, cfg, "alchemy-run/alchemy", fakeRunner(calls), {
    now: "2026-12-17T00:00:00Z",
  });
  assert(r.fresh && r.queued);
  assert(calls.every((c) => c[0] !== "git" || c.includes("core.hooksPath=/dev/null")));
  const e = (await readRegistry(h, cfg)).repos["alchemy-run/alchemy"];
  assertEquals([e.commit, e.branch, e.size_kb, e.depth], ["abc1234def", "main", 42, 50]);
  assertEquals(e.tags!.accepted, ["domain:infra", "lang:typescript", "lib:effect", "platform:cloudflare"]);
  assertEquals(e.tags!.unmapped, ["odd"]);
  await Deno.stat(join(h, "_repos.nosync", "README.md"));

  // second run: card exists now → tags mirrored, fetch instead of clone, cloned_at kept
  await Deno.writeTextFile(
    join(h, "alchemy-run-alchemy.md"),
    "---\nschema: 1\nurl: https://github.com/alchemy-run/alchemy\ntitle: A\n---\nbody\n",
  );
  const r2 = await cloneRepo(h, cfg, "alchemy-run/alchemy", fakeRunner(calls), {
    now: "2026-12-18T00:00:00Z",
  });
  assert(!r2.fresh && calls.some((c) => c.includes("fetch")));
  assertEquals(r2.entry.cloned_at, "2026-12-17T00:00:00Z");
  const card = await Deno.readTextFile(join(h, "alchemy-run-alchemy.md"));
  assert(
    card.includes("tags: [domain:infra, lang:typescript, lib:effect, platform:cloudflare]") &&
      card.endsWith("body\n"),
  );

  await removeRepo(h, cfg, "alchemy-run/alchemy");
  assertEquals((await readRegistry(h, cfg)).repos, {});
  await Deno.stat(join(h, "alchemy-run-alchemy.md"));
});

Deno.test("tier 2: skipped without a key; with a key the model's tags merge in and are recorded", async () => {
  const h = await hub();
  const calls: string[][] = [];
  const noKey = { env: {}, now: "2026-12-17T00:00:00Z" };
  const fakeRun: Runner = (cmd, args) =>
    cmd === "security" ? Promise.resolve({ code: 44, stdout: "", stderr: "" }) : fakeRunner(calls)(cmd, args);
  const r = await cloneRepo(h, cfg, "o/r", fakeRun, noKey);
  assertEquals(r.entry.tags!.tier2, { skipped: 'no key (TYPESAFE_API_KEY or Keychain "typesafe-api")' });

  let sent = "";
  const api = ((_u: string, init: RequestInit) => {
    sent = init.body as string;
    const qs = Object.keys(JSON.parse(sent).questions);
    return Promise.resolve(Response.json({
      model: "jev-1.16.0",
      answers: Object.fromEntries(qs.map((q, i) => [q, { noul: i === 0 ? 0.92 : 0.05 }])),
      usage: { input_tokens: 321 },
    }));
  }) as typeof fetch;
  const r2 = await cloneRepo(h, cfg, "o/r", fakeRun, { env: { TYPESAFE_API_KEY: "k" }, fetch: api });
  const t = r2.entry.tags!;
  assert("model" in t.tier2! && t.tier2.input_tokens === 321);
  assert(t.accepted.includes("domain:agent")); // first vocab entry answered 0.92
  assert(JSON.parse(sent).state.includes("Repository: o/r"));
});
