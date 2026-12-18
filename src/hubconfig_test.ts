import { assert, assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import { loadHubConfig } from "./hubconfig.ts";

const base = `version: 1
name: refs
scopes: [personal, work]
internal: _state/internal-domains.txt
sources:
  - type: inbox-file
    path: ~/inbox.txt
    label: share
    scope: personal
  - type: github-stars
    accounts:
      - { user: alice, label: gh:alice, scope: personal }
`;

async function hub(text: string) {
  const dir = await Deno.makeTempDir();
  await Deno.writeTextFile(join(dir, "magnest.yaml"), text);
  return dir;
}
const env = { HOME: "/home/alice" };

Deno.test("valid config gets defaults and expanded paths", async () => {
  const cfg = await loadHubConfig(await hub(base), env);
  assertEquals(cfg.language, "en");
  assertEquals(cfg.vocab, {});
  assertEquals(cfg.name, "refs");
  const inbox = cfg.sources[0];
  assert(inbox.type === "inbox-file");
  assertEquals(inbox.path, "/home/alice/inbox.txt");
});

Deno.test("config_invalid_yaml_reports_line", async () => {
  const err2 = await assertRejects(async () => loadHubConfig(await hub("version: 1\nname: [x\n"), env));
  assert(/line \d+/.test(String(err2)), String(err2));
  assert(String(err2).includes("magnest.yaml"));
});

Deno.test("missing internal is rejected", async () => {
  const dir = await hub(base.replace("internal: _state/internal-domains.txt\n", ""));
  await assertRejects(() => loadHubConfig(dir, env), Error, "internal");
});

Deno.test("internal: none is allowed", async () => {
  const cfg = await loadHubConfig(await hub(base.replace("_state/internal-domains.txt", "none")), env);
  assertEquals(cfg.internal, "none");
});

Deno.test("empty scopes rejected", async () => {
  await assertRejects(
    async () => loadHubConfig(await hub(base.replace("[personal, work]", "[]")), env),
    Error,
    "scopes",
  );
});

Deno.test("duplicate labels rejected", async () => {
  const dup = base.replace("label: gh:alice", "label: share");
  await assertRejects(async () => loadHubConfig(await hub(dup), env), Error, "duplicate label");
});

Deno.test("source scope must be one of scopes", async () => {
  const bad = base.replace(
    "{ user: alice, label: gh:alice, scope: personal }",
    "{ user: alice, label: gh:alice, scope: acme }",
  );
  await assertRejects(async () => loadHubConfig(await hub(bad), env), Error, "acme");
});

Deno.test("unknown source type rejected", async () => {
  const bad = base.replace("type: inbox-file", "type: carrier-pigeon");
  await assertRejects(async () => loadHubConfig(await hub(bad), env), Error, "sources");
});

Deno.test("missing magnest.yaml says so", async () => {
  await assertRejects(async () => loadHubConfig(await Deno.makeTempDir(), env), Error, "magnest.yaml");
});

Deno.test("old hubcap.yaml alone is not a hub", async () => {
  const dir = await Deno.makeTempDir();
  await Deno.writeTextFile(join(dir, "hubcap.yaml"), "version: 1\n");
  await assertRejects(() => loadHubConfig(dir, env), Error, "magnest.yaml not found — run `magnest init");
});

Deno.test("catalog settings live under catalog:, triage: is unknown", async () => {
  const cfg = await loadHubConfig(await hub(base + "catalog:\n  gh_user: alice\n"), env);
  assertEquals(cfg.catalog?.gh_user, "alice");
  await assertRejects(
    async () => loadHubConfig(await hub(base + "triage:\n  gh_user: alice\n"), env),
    Error,
    '"triage"',
  );
});
