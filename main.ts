import { parseArgs } from "@std/cli/parse-args";
import { basename, dirname, fromFileUrl, join, resolve } from "@std/path";
import { addFromChat, collect, readInternalDomains, type Summary } from "./src/collect.ts";
import { appendDropped, queueDone, queueNext, withLock, writeAtomic } from "./src/store.ts";
import {
  type Env,
  HUB_CONFIG_FILE,
  listHubs,
  loadUserConfig,
  resolveHub,
  saveUserConfig,
} from "./src/hub.ts";
import { type HubConfig, loadHubConfig } from "./src/hubconfig.ts";
import { writeSchema } from "./src/schema.ts";
import { validateHub } from "./src/validate.ts";
import { banner, bannerOpts } from "./src/banner.ts";
import { moveEntry } from "./src/move.ts";
import { cloneRepo, readRegistry, removeRepo, reposDir, tagRepos } from "./src/repos.ts";
import { findCards, formatShown } from "./src/show.ts";
import type { TagResult } from "./src/tags.ts";
import { userDataDir } from "./src/sources/chromium.ts";
import { denoRunner, type Runner } from "./src/sources/types.ts";

type Print = (...a: unknown[]) => void;
const TEMPLATES = join(dirname(fromFileUrl(import.meta.url)), "templates");
const LOG_DAYS = 30;

export const USAGE = `magnest — collect, catalog and look up scattered references

  magnest init [dir] [--name <name>] [--obsidian]
                                          create (or adopt) a hub; never overwrites files;
                                          --obsidian adds Bases views and .obsidian/ ignores
  magnest show <name> [--json]             find a card in every hub: path, summary, walkthrough, clone
  magnest where [--all]                    print the active hub (or all registered hubs as JSON)
  magnest doctor                           check config, sources, tokens, filters
  magnest config                           print the active hub config as JSON
  magnest collect [--dry-run]              read every source into the queue
  magnest queue next <n> [--source <label-prefix>] | done <canonical...> | drop <canonical...> --reason <r> | add <url> [--note <t>]
  magnest validate | schema                check cards against the hub schema | rewrite _schema.json
  magnest move <canonical> --to <hub>      move a card or queued item to another hub
  magnest clone <owner/repo|url> [--depth <n>]   clone or update a repo for deep reads, then tag it
  magnest tag [<owner/repo>... | --all] [--dry-run]  re-score tags from a clone (evidence + scores)
  magnest repos [--stale <days>] [--json] | repos rm <owner/repo>   list clones | delete one (card stays)
  magnest key [--check]                    paste the decision-model key once (stored in the Keychain) | test it
  magnest calibrate                        decision-model tags vs your hand-set domains (precision/recall)
  magnest install-skills [--claude] [--codex] [--copy]
  magnest install-schedule [--uninstall] [--hour <0-23>]

Global: --hub <dir> (else $MAGNEST_HUB, else default_hub in ~/.config/magnest/config.yaml, else cwd).`;

async function exists(p: string) {
  return await Deno.stat(p).then(() => true, () => false);
}

async function copyTemplate(name: string, dest: string, replace: Record<string, string> = {}) {
  if (await exists(dest)) return;
  await Deno.mkdir(dirname(dest), { recursive: true });
  let text = await Deno.readTextFile(join(TEMPLATES, name));
  for (const [k, v] of Object.entries(replace)) text = text.replaceAll(k, v);
  await Deno.writeTextFile(dest, text);
}

async function init(
  dir: string,
  name: string | undefined,
  obsidian: boolean,
  env: Env,
  print: Print,
): Promise<number> {
  const hub = resolve(dir);
  const hubName = name ?? hub.split("/").pop()!.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  for (const d of ["_state", "_inbox"]) await Deno.mkdir(join(hub, d), { recursive: true });
  await copyTemplate("magnest.yaml", join(hub, HUB_CONFIG_FILE), { __NAME__: hubName });
  await copyTemplate("internal-domains.txt", join(hub, "_state", "internal-domains.txt"));
  if (obsidian) {
    await copyTemplate("hub.base", join(hub, "_views", "hub.base"));
    await copyTemplate("obsidian-app.json", join(hub, ".obsidian", "app.json"));
  }
  const cfg = await loadHubConfig(hub, env);
  await writeSchema(hub, cfg);
  const uc = await loadUserConfig(env);
  const hubs = uc.hubs ?? [];
  if (!hubs.some((h) => resolve(h.path) === hub)) hubs.push({ name: cfg.name, path: hub });
  await saveUserConfig(env, { ...uc, hubs, default_hub: uc.default_hub ?? hub });
  print(`hub ready: ${hub}\nnext: edit ${join(hub, HUB_CONFIG_FILE)}, then \`magnest doctor\``);
  return 0;
}

async function doctor(hub: string, cfg: HubConfig, env: Env, run: Runner, print: Print): Promise<number> {
  const rows: [string, boolean, string][] = [["config", true, join(hub, HUB_CONFIG_FILE)]];
  const domains = await readInternalDomains(hub, cfg);
  rows.push([
    "internal filter",
    domains !== null,
    cfg.internal === "none" ? "disabled (internal: none)" : cfg.internal,
  ]);
  for (const s of cfg.sources) {
    if (s.type === "chromium-bookmarks") {
      const d = userDataDir(s, env);
      rows.push([`bookmarks ${s.browser ?? "custom"}`, !!d && await exists(d), d ?? "no preset for this OS"]);
    } else if (s.type === "github-stars") {
      for (const a of s.accounts) {
        const r = await run("gh", ["auth", "token", "--user", a.user]);
        rows.push([`gh ${a.user}`, r.code === 0, r.code === 0 ? "token ok" : r.stderr.trim()]);
      }
    } else if (s.type === "inbox-file") {
      rows.push([`inbox ${s.label}`, await exists(dirname(s.path)), s.path]);
    } else {
      for (const r of s.roots) rows.push([`${s.type} ${r.label}`, await exists(r.path), r.path]);
    }
  }
  if (cfg.sources.some((s) => s.type === "local-files")) {
    const r = await run("pdftotext", ["-v"]).catch(() => ({ code: 127, stdout: "", stderr: "" }));
    print(
      `${r.code === 127 ? "WARN" : "OK  "} pdftotext: ${
        r.code === 127 ? "not found, PDFs won't be searchable" : "found"
      }`,
    );
  }
  for (const [n, ok, m] of rows) print(`${ok ? "OK  " : "FAIL"} ${n}: ${m}`);
  const onPath = await (await import("./src/install.ts")).pathCheck(env);
  print(`${onPath.ok ? "OK  " : "WARN"} magnest: ${onPath.msg}`);
  return rows.every((r) => r[1]) ? 0 : 1;
}

/** Exit 0: one card, 1: none, 2: several (listed; pick one by its slug or owner/repo). */
async function show(
  q: string | undefined,
  flag: string | undefined,
  json: boolean,
  env: Env,
  cwd: string,
  print: Print,
) {
  if (!q) {
    print(USAGE);
    return 1;
  }
  const registered = await listHubs(env);
  let hubs = registered;
  if (flag || !registered.length) {
    const path = await resolveHub({ flag, env, cwd });
    hubs = [{ name: registered.find((h) => h.path === path)?.name ?? basename(path), path }];
  }
  const withRepos = await Promise.all(hubs.map(async (h) => {
    const cfg = await loadHubConfig(h.path, env).catch(() => null);
    return { ...h, repos: cfg ? reposDir(h.path, cfg) : undefined };
  }));
  const hits = await findCards(withRepos, q, env, (m) => console.error(`WARN ${m}`));
  if (json) print(JSON.stringify(hits, null, 2));
  else if (!hits.length) print(`no card matches "${q}"; add one with \`magnest queue add <url>\``);
  else if (hits.length === 1) print(formatShown(hits[0]));
  else {print([
      `${hits.length} cards match "${q}":`,
      ...hits.map((c) => `  ${c.title}  (${c.hub})  ${c.file}`),
    ].join("\n"));}
  return hits.length === 1 ? 0 : hits.length ? 2 : 1;
}

async function appendLog(hub: string, line: string) {
  const path = join(hub, "_state", "collect.log");
  await withLock(hub, async () => {
    const old = (await Deno.readTextFile(path).catch(() => "")).split("\n").filter(Boolean);
    const cutoff = new Date(Date.now() - LOG_DAYS * 864e5).toISOString();
    await writeAtomic(path, [...old.filter((l) => l.slice(0, 24) >= cutoff), line].join("\n") + "\n");
  });
}

function tier2Line(t: TagResult): string {
  const d = t.disputed?.length ? `; disputed (rules yes, model no): ${t.disputed.join(", ")}` : "";
  if (!t.tier2) return "tier 2: not run";
  return "skipped" in t.tier2
    ? `tier 2 skipped: ${t.tier2.skipped}`
    : `tier 2: ${t.tier2.model}, ${t.tier2.input_tokens} input tokens${d}`;
}

function summaryLine(s: Summary): string {
  const errs = Object.entries(s.errors).map(([k, v]) => `${k}: ${v}`).join("; ");
  return `new=${s.new} dup=${s.dup} dropped=${s.dropped} skipped=${s.skipped} warnings=${s.warnings.length} errors=${
    errs || "none"
  }`;
}

function dryRunReport(s: Summary, cfg: HubConfig, print: Print) {
  const host = (u: string) => u.startsWith("http") ? new URL(u).hostname : u.split(":")[0];
  const count = (items: { canonical: string }[], key: (c: string) => string) => {
    const m = new Map<string, number>();
    for (const it of items) m.set(key(it.canonical), (m.get(key(it.canonical)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  print("\n# filtered as internal:");
  for (const [h, n] of count(s.internal, host)) print(`  ${n}\t${h}`);
  const internal = new Set(s.internal.map((i) => i.canonical));
  // Non-default scopes are the ones where company links hide: list their top hosts and GitHub owners.
  for (const [label, items] of Object.entries(s.bySource)) {
    const scope = items[0]?.scope;
    if (!scope || scope === cfg.scopes[0]) continue;
    const kept = items.filter((i) => !internal.has(i.canonical) && i.canonical.startsWith("http"));
    print(`\n# ${label} (${scope}): top hosts NOT filtered`);
    for (const [h, n] of count(kept, host).slice(0, 30)) print(`  ${n}\t${h}`);
    const gh = kept.filter((i) => host(i.canonical) === "github.com");
    if (gh.length) {
      print(`  github.com by owner (add "github.com/<owner>" to the internal list if it is a company):`);
      for (const [o, n] of count(gh, (c) => new URL(c).pathname.split("/")[1])) print(`    ${n}\t${o}`);
    }
  }
  for (const w of s.warnings) print(`WARN ${w}`);
}

export async function run(
  argv: string[],
  env: Env = Deno.env.toObject(),
  cwd = Deno.cwd(),
  print: Print = console.log,
  runner: Runner = denoRunner,
): Promise<number> {
  const bad: string[] = [];
  const args = parseArgs(argv, {
    boolean: ["obsidian", "dry-run", "all", "claude", "codex", "copy", "uninstall", "help", "json", "check"],
    string: ["hub", "name", "note", "reason", "to", "hour", "depth", "stale", "source"],
    unknown: (a) => (a.startsWith("-") ? (bad.push(a), false) : true),
  });
  if (bad.length) {
    print(`unknown option: ${bad.join(" ")}\n\n${USAGE}`);
    return 1;
  }
  const [cmd, sub, ...rest] = args._.map(String);
  if (!cmd || args.help) {
    const tty = Deno.stdout.isTerminal();
    let cols: number | undefined;
    try {
      cols = tty ? Deno.consoleSize().columns : undefined;
    } catch { /* no size on this terminal: COLUMNS or 80 */ }
    print(`${banner(bannerOpts(env, tty, cols))}\n${USAGE}`);
    return cmd || args.help ? 0 : 1;
  }
  try {
    if (cmd === "init") return await init(sub ?? cwd, args.name, args.obsidian, env, print);
    if (cmd === "install-skills") {
      return await (await import("./src/install.ts")).installSkillsCmd(args, env, print); // needs no hub
    }
    if (cmd === "where" && args.all) {
      print(JSON.stringify(await listHubs(env)));
      return 0;
    }
    if (cmd === "show") return await show(sub, args.hub, args.json, env, cwd, print);
    const hub = await resolveHub({ flag: args.hub, env, cwd });
    if (cmd === "where") {
      print(hub);
      return 0;
    }
    const cfg = await loadHubConfig(hub, env);
    switch (cmd) {
      case "config":
        print(JSON.stringify(cfg));
        return 0;
      case "doctor":
        return await doctor(hub, cfg, env, runner, print);
      case "collect": {
        const s = await collect({ hubDir: hub, cfg, dryRun: args["dry-run"], run: runner, env });
        const line = `${new Date().toISOString()} ${args["dry-run"] ? "[dry-run] " : ""}${summaryLine(s)}`;
        print(line);
        if (args["dry-run"]) dryRunReport(s, cfg, print);
        else await appendLog(hub, line);
        return s.errors["internal-domains"] ? 1 : 0;
      }
      case "queue":
        if (sub === "next") {
          const n = Number(rest[0] ?? 20);
          if (!Number.isInteger(n) || n < 1) {
            throw new Error(`queue next: expected a positive number, got "${rest[0]}"`);
          }
          for (const it of await queueNext(hub, n, args.source)) print(JSON.stringify(it));
          return 0;
        }
        if (sub === "done" && rest.length) {
          print(`done ${await queueDone(hub, rest)}`);
          return 0;
        }
        if (sub === "drop" && rest.length && args.reason) {
          const at = new Date().toISOString();
          await appendDropped(hub, rest.map((canonical) => ({ canonical, reason: args.reason!, at })));
          print(`dropped ${await queueDone(hub, rest)}`);
          return 0;
        }
        if (sub === "add" && rest[0]) {
          const r = await addFromChat(hub, cfg, rest[0], args.note);
          print(
            {
              queued: "queued",
              exists: "already known",
              internal: "internal link, not added",
              invalid: "invalid URL",
              "no-filter": `internal list ${cfg.internal} missing, not added`,
            }[r],
          );
          return r === "invalid" || r === "no-filter" ? 1 : 0;
        }
        break;
      case "validate": {
        const bad = await validateHub(hub, cfg);
        for (const b of bad) print(`${b.file}: ${b.errors.join("; ")}`);
        print(bad.length ? `${bad.length} invalid file(s)` : "ok");
        return bad.length ? 1 : 0;
      }
      case "schema":
        await writeSchema(hub, cfg);
        print(join(hub, "_schema.json"));
        return 0;
      case "move": {
        if (!sub || !args.to) break;
        const hubs = await listHubs(env);
        const to = hubs.find((h) => h.name === args.to)?.path ?? resolve(cwd, args.to);
        await moveEntry(hub, to, sub);
        print(`moved ${sub} → ${to}`);
        return 0;
      }
      case "clone": {
        if (!sub) break;
        const depth = args.depth === undefined ? undefined : Number(args.depth);
        if (depth !== undefined && !(Number.isInteger(depth) && depth > 0)) {
          throw new Error(`--depth: expected a positive number, got "${args.depth}"`);
        }
        const r = await cloneRepo(hub, cfg, sub, runner, { depth, env });
        const t = r.entry.tags!;
        print(
          `${r.fresh ? "cloned" : "updated"} ${r.key} @ ${
            r.entry.commit.slice(0, 7)
          } (${r.entry.size_kb} KB)`,
        );
        print(`tags: ${t.accepted.join(", ") || "-"}`);
        if (t.candidates.length) {
          print(`candidates: ${t.candidates.map((c) => `${c.tag} ${c.score}`).join(", ")}`);
        }
        if (t.unmapped.length) print(`unmapped topics: ${t.unmapped.join(", ")}`);
        print(tier2Line(t));
        print(
          r.entry.card
            ? `card: ${r.entry.card}`
            : r.queued
            ? "no card yet: queued for triage"
            : "no card yet",
        );
        return 0;
      }
      case "tag": {
        const keys = args.all ? "all" : [sub, ...rest].filter(Boolean);
        if (keys !== "all" && !keys.length) break;
        const res = await tagRepos(hub, cfg, keys, runner, { dryRun: args["dry-run"], env });
        for (const [k, t] of Object.entries(res)) {
          print(`${k}: ${t.accepted.join(", ") || "-"}`);
          for (const c of t.candidates) print(`  candidate ${c.tag} ${c.score} ← ${c.evidence.join(", ")}`);
          if (t.unmapped.length) print(`  unmapped topics: ${t.unmapped.join(", ")}`);
          print(`  ${tier2Line(t)}`);
        }
        return 0;
      }
      case "key": {
        const { checkKey, readSecret, storeKey } = await import("./src/key.ts");
        const { decisionCfg } = await import("./src/repos.ts");
        const dc = decisionCfg(cfg);
        if (!dc) throw new Error("decisions are disabled in magnest.yaml");
        if (!args.check) {
          const key = await readSecret("Paste TypeSafe key (hidden): ");
          if (!key) throw new Error("no key entered");
          await storeKey(dc, key, env, runner);
          print(`saved to Keychain "${dc.keychain}"`);
        }
        const msg = await checkKey(dc, env, runner);
        print(msg);
        return msg.startsWith("key ok") ? 0 : 1;
      }
      case "calibrate": {
        const { calibrate } = await import("./src/calibrate.ts");
        const c = await calibrate(hub, cfg, runner, env);
        print(`model ${c.model}, ${c.cards} hand-labelled card(s) (domain only)`);
        print("threshold\tTP\tFP\tFN\tprecision\trecall");
        for (const r of c.rows) print([r.threshold, r.tp, r.fp, r.fn, r.precision, r.recall].join("\t"));
        for (const m of c.misses) print(`  ${m}`);
        if (c.cards < 30) {
          print(`note: ${c.cards} cards is too few to trust these numbers; re-run as the hub grows`);
        }
        return 0;
      }
      case "repos": {
        if (sub === "rm" && rest[0]) {
          await removeRepo(hub, cfg, rest[0]);
          print(`removed clone ${rest[0]} (card kept)`);
          return 0;
        }
        if (sub) break;
        const stale = args.stale === undefined ? 0 : Number(args.stale);
        if (!(stale >= 0)) throw new Error(`--stale: expected days, got "${args.stale}"`);
        const cutoff = new Date(Date.now() - stale * 864e5).toISOString();
        const rows = Object.entries((await readRegistry(hub, cfg)).repos)
          .filter(([, e]) => !stale || e.fetched_at < cutoff);
        if (args.json) {
          print(JSON.stringify(Object.fromEntries(rows)));
          return 0;
        }
        for (const [k, e] of rows) {
          print(
            [
              k,
              e.commit.slice(0, 7),
              e.fetched_at.slice(0, 10),
              `${Math.round(e.size_kb / 1024)}MB`,
              e.card ?? "(no card)",
              (e.tags?.accepted ?? []).join(" "),
            ].join("\t"),
          );
        }
        if (!rows.length) print(stale ? `no clone older than ${stale} days` : "no clones");
        return 0;
      }
      case "install-schedule": {
        const m = await import("./src/install.ts");
        return await m.installScheduleCmd(hub, cfg, args, env, print, runner);
      }
    }
    print(USAGE);
    return 1;
  } catch (e) {
    print(`error: ${(e as Error).message}`);
    return 1;
  }
}

if (import.meta.main) Deno.exit(await run(Deno.args));
