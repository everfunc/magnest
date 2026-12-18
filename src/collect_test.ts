import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { addFromChat, collect, isInternal } from "./collect.ts";
import { readCursors, readDropped, readQueue } from "./store.ts";
import type { Runner } from "./sources/types.ts";
import type { HubConfig } from "./hubconfig.ts";

const bm = (children: unknown[]) =>
  JSON.stringify({ roots: { bookmark_bar: { type: "folder", name: "Bookmarks Bar", children } } });
const url = (name: string, u: string) => ({ type: "url", name, url: u });

async function setup(opts: { failGh?: boolean } = {}) {
  const root = await Deno.makeTempDir();
  const hub = join(root, "hub");
  const dia = join(root, "dia");
  await Deno.mkdir(join(hub, "_state"), { recursive: true });
  await Deno.mkdir(join(dia, "Default"), { recursive: true });
  await Deno.mkdir(join(dia, "Profile 1"), { recursive: true });
  await Deno.writeTextFile(
    join(dia, "Local State"),
    JSON.stringify({
      profile: { info_cache: { "Default": { name: "Work" }, "Profile 1": { name: "Personal" } } },
    }),
  );
  await Deno.writeTextFile(
    join(dia, "Default", "Bookmarks"),
    bm([url("Jira", "https://acme.atlassian.net/browse/X-1"), url("Tool", "https://x.acme-corp.com/a")]),
  );
  await Deno.writeTextFile(
    join(dia, "Profile 1", "Bookmarks"),
    bm([url("Baserow", "https://github.com/baserow/baserow"), url("Magic", "https://magicui.design/")]),
  );
  await Deno.writeTextFile(
    join(hub, "_state", "internal-domains.txt"),
    "# company\nacme.atlassian.net\nacme-corp.com\n",
  );
  await Deno.writeTextFile(
    join(hub, "known.md"),
    "---\nschema: 1\nurl: https://magicui.design\ntitle: Magic\nseen_in: [gh:alice]\n---\n",
  );
  const inbox = join(root, "magnest-inbox.txt");
  await Deno.writeTextFile(inbox, "https://blog.example.com/post?utm_source=x\tđọc sau\n");
  const run: Runner = (_c, args, env) => {
    if (args[0] === "auth") {
      const user = args[args.indexOf("--user") + 1];
      if (opts.failGh && user === "acme-alice") {
        return Promise.resolve({ code: 1, stdout: "", stderr: "x" });
      }
      return Promise.resolve({ code: 0, stdout: `tok-${user}`, stderr: "" });
    }
    const lines = env!.GH_TOKEN === "tok-acme-alice"
      ? [{
        starred_at: "2026-11-01T00:00:00Z",
        repo: { html_url: "https://github.com/Baserow/baserow", full_name: "baserow/baserow" },
      }]
      : [];
    return Promise.resolve({ code: 0, stdout: lines.map((l) => JSON.stringify(l)).join("\n"), stderr: "" });
  };
  return { root, hub, dia, inbox, run };
}

const hubCfg = (s: { dia: string; inbox: string }, over: Partial<HubConfig> = {}): HubConfig => ({
  version: 1,
  name: "refs",
  scopes: ["personal", "work", "acme"],
  language: "en",
  vocab: {},
  internal: "_state/internal-domains.txt",
  sources: [
    {
      type: "chromium-bookmarks",
      path: s.dia,
      profiles: [
        { dir: "Default", name: "Work", label: "chrome:work", scope: "work" },
        { dir: "Profile 1", name: "Personal", label: "chrome:personal", scope: "personal" },
      ],
    },
    {
      type: "github-stars",
      accounts: [
        { user: "alice", label: "gh:alice", scope: "personal" },
        { user: "acme-alice", label: "gh:acme-alice", scope: "acme" },
      ],
    },
    { type: "inbox-file", path: s.inbox, label: "share", scope: "personal" },
  ],
  ...over,
});

const opts = (s: Awaited<ReturnType<typeof setup>>, dryRun = false, over: Partial<HubConfig> = {}) => ({
  hubDir: s.hub,
  cfg: hubCfg(s, over),
  dryRun,
  run: s.run,
  env: { HOME: s.root },
});

Deno.test("collect queues new, merges sources, drops internal, tags known, is idempotent", async () => {
  const s = await setup();
  const sum = await collect(opts(s));
  const q = await readQueue(s.hub);
  assertEquals(q.map((i) => i.canonical).sort(), [
    "https://blog.example.com/post",
    "https://github.com/baserow/baserow",
  ]);
  const baserow = q.find((i) => i.canonical.includes("baserow"))!;
  assertEquals(baserow.seen_in.sort(), ["chrome:personal", "gh:acme-alice"]);
  assertEquals(baserow.scope, "personal");
  assertEquals((await readDropped(s.hub)).map((d) => d.reason), ["internal-tool", "internal-tool"]);
  assert(
    (await Deno.readTextFile(join(s.hub, "known.md"))).includes("seen_in: [gh:alice, chrome:personal]"),
  );
  assertEquals(sum.new, 2);
  assertEquals(sum.dropped, 2);
  assertEquals(sum.dup, 1);
  assertEquals((await readCursors(s.hub))["share"], "1");

  const again = await collect(opts(s));
  assertEquals(again.new, 0);
  assertEquals((await readQueue(s.hub)).length, 2);
  assertEquals((await readDropped(s.hub)).length, 2);
});

Deno.test("collect_rename_same_url_no_new_entry", async () => {
  const s = await setup();
  await collect(opts(s));
  await Deno.writeTextFile(
    join(s.dia, "Profile 1", "Bookmarks"),
    bm([url("Renamed!", "https://github.com/baserow/baserow/")]),
  );
  assertEquals((await collect(opts(s))).new, 0);
});

Deno.test("collect dry run writes nothing", async () => {
  const s = await setup();
  const before = await Array.fromAsync(Deno.readDir(join(s.hub, "_state")));
  const sum = await collect(opts(s, true));
  assertEquals(sum.new, 2);
  const after = await Array.fromAsync(Deno.readDir(join(s.hub, "_state")));
  assertEquals(after.map((e) => e.name).sort(), before.map((e) => e.name).sort());
  assert(!(await Deno.readTextFile(join(s.hub, "known.md"))).includes("chrome:personal"));
});

Deno.test("collect keeps going when one source fails and keeps its cursor", async () => {
  const s = await setup({ failGh: true });
  const sum = await collect(opts(s));
  assert(sum.errors["gh:acme-alice"]);
  assertEquals(sum.new, 2);
  assertEquals((await readCursors(s.hub))["gh:acme-alice"], undefined);
});

Deno.test("isInternal matches domain and subdomains only", () => {
  const list = ["acme.atlassian.net", "acme.com"];
  assert(isInternal("https://x.acme.com/a", list));
  assert(isInternal("https://acme.atlassian.net/browse/1", list));
  assert(!isInternal("https://foo.atlassian.net/browse/1", list));
  assert(!isInternal("https://notacme.com", list));
});

Deno.test("addFromChat queues once and refuses duplicates", async () => {
  const s = await setup();
  assertEquals(await addFromChat(s.hub, hubCfg(s), "https://new.dev/x?utm_source=a", "run nền"), "queued");
  assertEquals(await addFromChat(s.hub, hubCfg(s), "https://new.dev/x", undefined), "exists");
  assertEquals(await addFromChat(s.hub, hubCfg(s), "https://magicui.design", undefined), "exists");
  assertEquals(await addFromChat(s.hub, hubCfg(s), "https://acme-corp.com", undefined), "internal");
  const q = await readQueue(s.hub);
  assertEquals(q[0].seen_in, ["chat"]);
  assertEquals(q[0].note, "run nền");
});

Deno.test("isInternal supports host+path prefixes like github.com/<org>", () => {
  const list = ["github.com/qpcompany", "figma.com"];
  assert(isInternal("https://github.com/qpcompany/site", list));
  assert(!isInternal("https://github.com/qpcompanyx/site", list));
  assert(!isInternal("https://github.com/other/qpcompany", list));
  assert(isInternal("https://www.figma.com/file/abc", list));
});

Deno.test("collect fails closed when internal-domains.txt is missing", async () => {
  const s = await setup();
  await Deno.remove(join(s.hub, "_state", "internal-domains.txt"));
  const sum = await collect(opts(s));
  assert(sum.errors["internal-domains"]);
  assertEquals(sum.new, 0);
  assertEquals((await readQueue(s.hub)).length, 0);
});

Deno.test("addFromChat refuses when internal-domains.txt is missing", async () => {
  const s = await setup();
  await Deno.remove(join(s.hub, "_state", "internal-domains.txt"));
  assertEquals(await addFromChat(s.hub, hubCfg(s), "https://new.dev/x", undefined), "no-filter");
});

Deno.test("internal: none disables the filter", async () => {
  const s = await setup();
  const sum = await collect(opts(s, false, { internal: "none" }));
  assertEquals(sum.dropped, 0);
  assertEquals(sum.new, 4);
});

Deno.test("merged scope follows the order of scopes", async () => {
  const s = await setup();
  await collect(opts(s, false, { scopes: ["acme", "personal", "work"] }));
  const baserow = (await readQueue(s.hub)).find((i) => i.canonical.includes("baserow"))!;
  assertEquals(baserow.scope, "acme");
});

Deno.test("local_repo_ssh_remote_merges_with_star", async () => {
  const s = await setup();
  const ws = join(s.root, "ws");
  await Deno.mkdir(join(ws, "baserow"), { recursive: true });
  const git = (...a: string[]) =>
    new Deno.Command("git", { args: ["-C", join(ws, "baserow"), ...a] }).output();
  await git("init", "-q");
  await git("remote", "add", "origin", "git@github.com:baserow/baserow.git");
  const base = hubCfg(s);
  const cfg = {
    ...base,
    sources: [
      ...base.sources,
      { type: "local-repos" as const, roots: [{ label: "ws", path: ws, scope: "personal" }] },
    ],
  };
  await collect({
    hubDir: s.hub,
    cfg,
    dryRun: false,
    run: async (c, a, e) => c === "git" ? await realGit(a) : s.run(c, a, e),
    env: { HOME: s.root },
  });
  const q = (await readQueue(s.hub)).filter((i) => i.canonical === "https://github.com/baserow/baserow");
  assertEquals(q.length, 1);
  assertEquals(q[0].seen_in.sort(), ["chrome:personal", "gh:acme-alice", "repo:ws"]);
  assertEquals(q[0].path, join(ws, "baserow"));
});

async function realGit(args: string[]) {
  const o = await new Deno.Command("git", { args, stdout: "piped", stderr: "piped" }).output();
  const d = new TextDecoder();
  return { code: o.code, stdout: d.decode(o.stdout), stderr: d.decode(o.stderr) };
}

Deno.test("catalog uses canonical frontmatter for local entries", async () => {
  const s = await setup();
  await Deno.writeTextFile(
    join(s.hub, "local-x.md"),
    "---\nschema: 1\ncanonical: local:ws/x\npath: /tmp/x\ntitle: x\nseen_in: [repo:ws]\n---\n",
  );
  const { loadCatalog } = await import("./catalog.ts");
  assert((await loadCatalog(s.hub)).has("local:ws/x"));
});

async function filesHub() {
  const s = await setup();
  const dl = join(s.root, "dl");
  await Deno.mkdir(dl);
  await Deno.writeTextFile(join(dl, "paper.md"), "# Paper\nbody");
  const base = hubCfg(s, { internal: "none" });
  const cfg: HubConfig = {
    ...base,
    sources: [{ type: "local-files", roots: [{ label: "dl", path: dl, scope: "personal" }], exts: ["md"] }],
  };
  return {
    s,
    dl,
    cfg,
    o: (dryRun = false) => ({ hubDir: s.hub, cfg, dryRun, run: s.run, env: { HOME: s.root } }),
  };
}

Deno.test("local_files_moved_and_duplicate", async () => {
  const { s, dl, o } = await filesHub();
  await collect(o());
  const [item] = await readQueue(s.hub);
  assert(item.canonical.startsWith("sha256:"));
  assertEquals(item.extracted, "ok");
  const hash = item.canonical.slice(7);
  assert((await Deno.readTextFile(join(s.hub, "_state", "extracted", `${hash}.md`))).includes("Paper"));
  // triage turns it into a card
  await Deno.writeTextFile(
    join(s.hub, "paper.md"),
    `---\nschema: 1\ncanonical: ${item.canonical}\nlocal: true\npath: ${
      join(dl, "paper.md")
    }\ntitle: Paper\nseen_in: [file:dl]\n---\nx\n`,
  );
  const { queueDone } = await import("./store.ts");
  await queueDone(s.hub, [item.canonical]);
  await Deno.mkdir(join(dl, "moved"));
  await Deno.rename(join(dl, "paper.md"), join(dl, "moved", "renamed.md"));
  const sum = await collect(o());
  assertEquals(sum.new, 0);
  assert(
    (await Deno.readTextFile(join(s.hub, "paper.md"))).includes(`path: ${join(dl, "moved", "renamed.md")}`),
  );
});

Deno.test("local file gone from every root is marked missing", async () => {
  const { s, dl, o } = await filesHub();
  await collect(o());
  const [item] = await readQueue(s.hub);
  await Deno.writeTextFile(
    join(s.hub, "paper.md"),
    `---\nschema: 1\ncanonical: ${item.canonical}\nlocal: true\npath: ${
      join(dl, "paper.md")
    }\ntitle: Paper\nseen_in: [file:dl]\n---\nx\n`,
  );
  await Deno.remove(join(dl, "paper.md"));
  await collect(o());
  assert((await Deno.readTextFile(join(s.hub, "paper.md"))).includes("missing: true"));
});

Deno.test("dry run does not extract text", async () => {
  const { s, o } = await filesHub();
  await collect(o(true));
  let exists = true;
  try {
    await Deno.stat(join(s.hub, "_state", "extracted"));
  } catch {
    exists = false;
  }
  assertEquals(exists, false);
});

Deno.test("collect warns about local items outside local_scopes", async () => {
  const s = await setup();
  const ws = join(s.root, "ws2");
  await Deno.mkdir(join(ws, "corp"), { recursive: true });
  await new Deno.Command("git", { args: ["-C", join(ws, "corp"), "init", "-q"] }).output();
  const base = hubCfg(s, { internal: "none", local_scopes: ["personal"] });
  const cfg: HubConfig = {
    ...base,
    sources: [{ type: "local-repos", roots: [{ label: "ws2", path: ws, scope: "work" }] }],
  };
  const sum = await collect({
    hubDir: s.hub,
    cfg,
    dryRun: true,
    run: (_c, a) => realGit(a),
    env: { HOME: s.root },
  });
  assertEquals(sum.warnings.length, 1);
  assert(sum.warnings[0].includes("local:ws2/corp"));
});

Deno.test("collect survives pdf extraction failure and keeps other sources", async () => {
  const { s, dl, cfg } = await filesHub();
  await Deno.writeTextFile(join(dl, "paper.pdf"), "%PDF-1.4");
  const run: Runner = (c, a, e) =>
    c === "pdftotext" ? Promise.reject(new Error("entity not found")) : s.run(c, a, e);
  const sum = await collect({
    hubDir: s.hub,
    cfg: {
      ...cfg,
      sources: [
        { type: "local-files", roots: [{ label: "dl", path: dl, scope: "personal" }], exts: ["md", "pdf"] },
        ...hubCfg(s).sources,
      ],
    },
    dryRun: false,
    run,
    env: { HOME: s.root },
  });
  assert(sum.new >= 3);
  const pdf = (await readQueue(s.hub)).find((i) => i.format === "pdf")!;
  assertEquals(pdf.extracted, "skipped");
});

Deno.test("identical files in two roots merge duplicates; existing card path is kept", async () => {
  const s = await setup();
  const r1 = join(s.root, "r1"), r2 = join(s.root, "r2");
  await Deno.mkdir(r1);
  await Deno.mkdir(r2);
  for (const p of [join(r1, "a.md"), join(r1, "b.md"), join(r2, "c.md")]) await Deno.writeTextFile(p, "same");
  const cfg: HubConfig = {
    ...hubCfg(s, { internal: "none" }),
    sources: [{
      type: "local-files",
      roots: [{ label: "r1", path: r1, scope: "personal" }, { label: "r2", path: r2, scope: "personal" }],
    }],
  };
  const o = { hubDir: s.hub, cfg, dryRun: false, run: s.run, env: { HOME: s.root } };
  await collect(o);
  const [item] = await readQueue(s.hub);
  assertEquals([item.path!, ...item.duplicates!].sort(), [
    join(r1, "a.md"),
    join(r1, "b.md"),
    join(r2, "c.md"),
  ]);
  await Deno.writeTextFile(
    join(s.hub, "same.md"),
    `---\nschema: 1\ncanonical: ${item.canonical}\nlocal: true\npath: ${
      join(r2, "c.md")
    }\ntitle: same\nseen_in: [file:r1, file:r2]\n---\nx\n`,
  );
  const { queueDone } = await import("./store.ts");
  await queueDone(s.hub, [item.canonical]);
  await collect(o);
  assert(
    (await Deno.readTextFile(join(s.hub, "same.md"))).includes(`path: ${JSON.stringify(join(r2, "c.md"))}`) ||
      (await Deno.readTextFile(join(s.hub, "same.md"))).includes(`path: ${join(r2, "c.md")}`),
  );
});
