import { assert, assertEquals } from "@std/assert";
import { readGithub } from "./github.ts";
import type { Runner } from "./types.ts";

const star = (at: string, full: string, desc = "") =>
  JSON.stringify({
    starred_at: at,
    repo: { html_url: `https://github.com/${full}`, full_name: full, description: desc },
  });

const accounts = [
  { user: "alice", label: "gh:alice", scope: "personal" as const },
  { user: "acme-alice", label: "gh:acme-alice", scope: "acme" as const },
];

function fakeRunner(stars: Record<string, string[]>, failToken: string[] = []): Runner {
  return (_cmd, args, env) => {
    if (args[0] === "auth") {
      const user = args[args.indexOf("--user") + 1];
      if (failToken.includes(user)) return Promise.resolve({ code: 1, stdout: "", stderr: "no token" });
      return Promise.resolve({ code: 0, stdout: `tok-${user}\n`, stderr: "" });
    }
    const user = env!.GH_TOKEN.replace("tok-", "");
    return Promise.resolve({ code: 0, stdout: (stars[user] ?? []).join("\n") + "\n", stderr: "" });
  };
}

Deno.test("readGithub maps stars and only keeps those newer than cursor", async () => {
  const run = fakeRunner({
    "alice": [
      star("2026-11-20T00:00:00Z", "Baserow/baserow", "Airtable alt"),
      star("2026-10-01T00:00:00Z", "old/repo"),
    ],
    "acme-alice": [],
  });
  const res = await readGithub(accounts, { "gh:alice": "2026-11-01T00:00:00Z" }, run);
  const me = res.find((r) => r.label === "gh:alice")!;
  assertEquals(me.items.length, 1);
  assertEquals(me.items[0].canonical, "https://github.com/baserow/baserow");
  assertEquals(me.items[0].title, "Baserow/baserow");
  assertEquals(me.items[0].note, "Airtable alt");
  assertEquals(me.items[0].saved_at, "2026-11-20T00:00:00Z");
  assertEquals(me.items[0].scope, "personal");
  assertEquals(me.cursor, "2026-11-20T00:00:00Z");
});

Deno.test("github_one_account_fails_other_continues", async () => {
  const run = fakeRunner({ "alice": [star("2026-11-20T00:00:00Z", "a/b")] }, ["acme-alice"]);
  const res = await readGithub(accounts, {}, run);
  const bad = res.find((r) => r.label === "gh:acme-alice")!;
  assert(bad.error);
  assertEquals(bad.cursor, undefined);
  assertEquals(res.find((r) => r.label === "gh:alice")!.items.length, 1);
});

Deno.test("readGithub keeps previous cursor when nothing new", async () => {
  const res = await readGithub(
    accounts.slice(0, 1),
    { "gh:alice": "2026-12-01T00:00:00Z" },
    fakeRunner({ "alice": [star("2026-11-20T00:00:00Z", "a/b")] }),
  );
  assertEquals(res[0].items, []);
  assertEquals(res[0].cursor, "2026-12-01T00:00:00Z");
});
