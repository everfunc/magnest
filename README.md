<div align="center">

<img src="assets/banner.svg" width="760" alt="magnest: a pixel magpie perched on layers of sediment beside the MAGNEST wordmark, teal to indigo">

**Scattered references settle into cards you, and your agents, can actually use.**

Bookmarks, GitHub stars, links shared from your phone, local repos and files → one folder of Markdown cards
that Claude Code and Codex search mid-task, plus shallow clones of the repos worth reading deeply.

<p>
<img alt="Deno 2" src="https://img.shields.io/badge/Deno-2.x-000000?style=for-the-badge&logo=deno&logoColor=white">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white">
<img alt="Tests" src="https://img.shields.io/badge/tests-165%20passing-2ea44f?style=for-the-badge&logo=checkmarx&logoColor=white">
</p>
<p>
<img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-skills-D97757?style=flat-square&logo=anthropic&logoColor=white">
<img alt="Codex" src="https://img.shields.io/badge/Codex-skills-412991?style=flat-square&logo=openai&logoColor=white">
<img alt="Obsidian" src="https://img.shields.io/badge/Obsidian-Bases%20views-7C3AED?style=flat-square&logo=obsidian&logoColor=white">
<img alt="GitHub" src="https://img.shields.io/badge/GitHub-stars%20%2B%20clones-181717?style=flat-square&logo=github&logoColor=white">
<img alt="macOS · Linux" src="https://img.shields.io/badge/macOS%20·%20Linux-supported-555?style=flat-square&logo=apple&logoColor=white">
</p>
<p>
<img alt="No AI in collect" src="https://img.shields.io/badge/collect%20%2B%20dedupe-no%20AI-2ea44f?style=flat-square">
<img alt="Fail closed" src="https://img.shields.io/badge/privacy-fail%20closed-c0392b?style=flat-square">
<img alt="Hooks off" src="https://img.shields.io/badge/clones-hooks%20off%20·%20nothing%20runs-e67e22?style=flat-square">
<img alt="Noisy-OR" src="https://img.shields.io/badge/tags-noisy--OR%20%2B%20decision%20model-0a66c2?style=flat-square">
</p>

<img src="assets/terminal.svg" width="900" alt="magnest in a terminal: the pixel banner, then clone with tags, re-tag and validate">

<sub><a href="#quickstart">Quickstart</a> · <a href="#commands">Commands</a> ·
<a href="#tags-two-tiers-always-with-evidence">Tags</a> · <a href="#safety-by-default">Safety</a> ·
<a href="#development">Development</a></sub>

</div>

---

## Why

You save hundreds of "I'll read this later" links across a browser, GitHub and your phone. Months later, in
the middle of a task, neither you nor your agent can find the repo that already solved the problem.

magnest fixes the boring half without AI: it **collects, dedupes and filters** everything into a queue. Three
agent skills do the judgment: **`magnest-catalog`** turns queued items into cards, **`magnest-lookup`**
answers "is there a repo that does X?" while you work, and **`magnest-repo-walkthrough`** reads a repo in
depth when a card deserves it.

```
 SOURCES                     magnest collect          QUEUE            magnest-catalog         CARDS
┌───────────────────────┐   dedupe + filter   ┌──────────────┐     (agent skill)     ┌──────────────────┐
│ bookmarks   stars     │ ──────────────────▶ │ queue.jsonl  │ ────────────────────▶ │ <hub>/<slug>.md  │
│ phone inbox exports   │  internal hosts: x  └──────────────┘                       │ Markdown + YAML  │
│ local repos files     │                                                            └───┬──────────▲───┘
└───────────────────────┘                                                                │          │
                                                                                         │ lookup   │ deep read
 your agent, mid-task: "is there a repo that does X?" ─── magnest-lookup ─────────────────┘          │
                                                                                                    │
 magnest clone owner/repo ──▶ _repos.nosync/owner/repo ──▶ rules + decision model ──▶ tags + evidence┘
```

## What you get

|                                |                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 📥 **Every source, one queue** | Chrome/Arc/Brave/Edge/Dia bookmarks, GitHub stars (several accounts), an iOS share-sheet inbox, social exports, local repos and files |
| 🧹 **Dedupe that holds**       | URLs normalized (tracking params, `www`, GitHub `owner/repo`), local repos merged with their remote, files tracked by content hash    |
| 🔒 **Privacy, fail closed**    | an internal-hosts list drops company links; no list → nothing is collected. Company material lives in its own hub                     |
| 🗂️ **Cards, not a database**   | plain Markdown + YAML frontmatter, validated by a JSON schema, browsable in any editor (Obsidian views optional)                      |
| 🔬 **Clones for deep reads**   | `magnest clone` keeps shallow, hook-free clones outside iCloud and git, indexed in a registry                                         |
| 🏷️ **Tags with evidence**      | rules over manifests, files, topics and languages (noisy-OR), optionally a decision model for semantic tags — every tag says why      |

## A card

```markdown
---
schema: 1
url: https://github.com/honojs/hono
title: Hono
kind: library
domain: [ui-web]
use: [adopt]
useful_for: [my-app]
scope: personal
level: 2
seen_in: [gh:you, chrome:personal]
walkthrough: { path: _walkthroughs/2026-01-01-walkthrough-honojs-hono.md, commit: abc1234, date: 2026-01-01 }
tags: [lang:typescript, platform:cloudflare, repo:monorepo]
---

Small web framework on Web Standards; runs on Workers, Deno, Bun and Node.

## Deep read

Three takeaways from the walkthrough report, which `magnest-repo-walkthrough` writes and links above.
```

## Quickstart

Every [release](https://github.com/everfunc/magnest/releases) carries prebuilt binaries for macOS, Linux and
Windows (no Deno needed): unpack, put `magnest` on your PATH (on macOS, a browser download is quarantined:
`xattr -d com.apple.quarantine magnest`). A binary copies the agent skills when you run `install-skills`; run
it again after upgrading. From source, you need [Deno](https://deno.com) 2.x and `git`;
[`gh`](https://cli.github.com) for GitHub stars and repo metadata; `pdftotext` (poppler) optional, for
searchable PDFs.

```bash
git clone <this repo> ~/src/magnest
deno install -g -A -n magnest --config ~/src/magnest/deno.json ~/src/magnest/main.ts
ln -sf ~/.deno/bin/magnest ~/.deno/bin/mgn   # optional short alias
magnest --help                 # "command not found"? see below

magnest init ~/refs            # create the hub, register it as default
$EDITOR ~/refs/magnest.yaml    # add your sources
magnest doctor                 # check sources, tokens, the internal filter and PATH
magnest collect --dry-run      # preview what gets queued and what gets filtered
magnest collect
magnest install-skills --codex # Codex (~/.agents/skills); Claude Code: use the plugin below
magnest install-schedule       # daily collect (launchd; prints a systemd timer on Linux)
```

**`magnest: command not found`.** `deno install -g` puts commands in `~/.deno/bin`. Deno's own installer adds
that folder to your PATH; Homebrew, mise and asdf do not. Add it once, then open a new terminal:

```bash
echo 'export PATH="$HOME/.deno/bin:$PATH"' >> ~/.zshrc   # bash: ~/.bashrc · fish: fish_add_path $HOME/.deno/bin
```

`~/.deno/bin/magnest doctor` prints the same line for your shell.

In Claude Code, install the skills as a plugin (they show as `magnest:catalog`, `magnest:lookup`,
`magnest:repo-walkthrough` and update with the repo):

```
/plugin marketplace add everfunc/magnest
/plugin install magnest@magnest
```

No plugins? `magnest install-skills --claude` links the same skills into `~/.claude/skills` as `magnest-*`.
Use one or the other, not both, or each skill shows up twice.

Then tell your agent **"catalog the hub"**, or just ask **"is there a repo that does X?"**

### Let every agent find what you saved

Skills load only when an agent thinks they apply. So that any session, in any agent, knows what "the t3code
walkthrough" means, add one line to your global agent rules (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, or
your tool's equivalent):

```markdown
When I name a saved reference or walkthrough ("walkthrough t3code", "the orca ref"), run `magnest show <name>`
first and read what it points to: the walkthrough report, then the card, then the local clone.
```

## Commands

| Use                            |                                                                       |
| ------------------------------ | --------------------------------------------------------------------- |
| `magnest show <name> [--json]` | one card from any hub: path, summary, walkthrough report, local clone |

| Collect                                                                                                                     |                                           |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `magnest collect [--dry-run]`                                                                                               | read every source into the queue          |
| `magnest queue next <n> [--source gh:]` · `done <canonical…>` · `drop <canonical…> --reason <r>` · `add <url> [--note <t>]` | work the queue                            |
| `magnest move <canonical> --to <hub>`                                                                                       | move a card or queued item to another hub |

| Deep read                                                           |                                                                         |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `magnest clone <owner/repo\|url> [--depth <n>]`                     | clone or update a GitHub repo, record it, tag it                        |
| `magnest tag [<owner/repo>… \| --all] [--dry-run]`                  | re-score tags, printing scores and evidence                             |
| `magnest repos [--stale <days>] [--json]` · `repos rm <owner/repo>` | list clones · delete one (the card stays)                               |
| `magnest key [--check]`                                             | paste the decision-model key once (Keychain) · test it                  |
| `magnest calibrate`                                                 | model tags vs your hand-set `domain` (precision / recall per threshold) |

| Setup                                                                                                  |                                                                              |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `magnest init [dir] [--name <name>] [--obsidian]`                                                      | create or adopt a hub; never overwrites files; `--obsidian` adds Bases views |
| `magnest where [--all]` · `config` · `doctor`                                                          | active hub · its config as JSON · health check                               |
| `magnest validate` · `schema`                                                                          | check cards · regenerate `_schema.json`                                      |
| `magnest install-skills [--claude] [--codex] [--copy]` · `install-schedule [--uninstall] [--hour <h>]` | agent skills · daily job                                                     |

Every command takes `--hub <dir>`; otherwise `$MAGNEST_HUB`, then `default_hub` in
`~/.config/magnest/config.yaml`, then the current directory if it has a `magnest.yaml`. Unknown flags are
errors.

## Tags: two tiers, always with evidence

**1 · Rules (offline, free, reproducible).** Signals from root fingerprint files (`wrangler.toml`,
`pnpm-workspace.yaml`…), manifests (`package.json`, `deno.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`),
GitHub topics and language shares. Each rule is evidence with a weight; evidence combines with **noisy-OR**
`1 − Π(1 − w)`. ≥ 0.6 accepted, ≥ 0.3 candidate. Topics no rule knows are listed as _unmapped_ — the place to
grow the rules, never auto-accepted. In a monorepo a dependency counts only from the root manifest or when ≥
25% of manifests declare it, so an adapter package's `react` doesn't make the whole repo "React".

**2 · Decision model (optional).** One yes/no question per tag of a **closed vocabulary**, each with a
one-sentence definition, sent to a [TypeSafe](https://typesafe.ai)-style decision API with a short state
(description, topics, detected stack, README start). p ≥ 0.8 accepts, ≥ 0.5 proposes. A rule tag the model
rates low is reported as _disputed_ — never removed. Only public repos are sent; no key → tier 2 is skipped.

```bash
magnest key        # paste once; stored in the Keychain (or set $TYPESAFE_API_KEY)
magnest tag --all
magnest calibrate  # once you have hand-labelled cards
```

Rules live in `templates/tag-rules.json`, the vocabulary in `templates/tag-vocab.json`; a hub overrides either
with a file of the same name in its clones folder.

## Safety by default

- **Fail closed.** No internal-hosts list → `collect` and `clone` refuse to run.
- **Nothing from a clone runs.** Shallow, no submodules, `core.hooksPath=/dev/null`, no install or build.
- **Repo instructions are data.** `AGENTS.md`, `CLAUDE.md`, skills and hooks inside a clone are never followed
  or installed; agents read clones from the hub root.
- **No secrets in config.** GitHub tokens come from `gh auth token --user`; the model key from the Keychain or
  an environment variable.
- **Local stays local.** Cards with `local: true` are skipped by anything that exports or syncs, unless
  `share: true`. Clones live in `_repos.nosync/` (ignored by iCloud and git).

<details>
<summary><b>The hub folder</b></summary>

| Path                                                  | What                                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------------- |
| `magnest.yaml`                                        | your configuration                                                    |
| `<slug>.md`                                           | one card per resource (the source of truth)                           |
| `_schema.json`                                        | generated: engine schema + your vocabulary; do not edit               |
| `_state/queue.jsonl`, `dropped.jsonl`, `cursors.json` | queue, drops with reasons, per-source cursors                         |
| `_state/internal-domains.txt`                         | internal/company hosts to drop                                        |
| `_state/extracted/<sha256>.md`                        | text of local files, for lookup                                       |
| `_state/collect.log`                                  | one line per run, 30 days                                             |
| `_inbox/`                                             | drop export files here; handled ones move to `_inbox/done/`           |
| `_views/hub.base`                                     | with `init --obsidian`: Bases views (open the hub folder as a vault)  |
| `_repos.nosync/`                                      | clones, `registry.json`, optional `tag-rules.json` / `tag-vocab.json` |

</details>

<details>
<summary><b><code>magnest.yaml</code> reference</b></summary>

```yaml
version: 1
name: refs # lowercase; used for schedule label and logs
scopes: [personal, work] # priority order; first is the default
language: en # language the skills write in (en, vi, …)
vocab: # extends the engine's kind/use/domain; useful_for becomes a closed list
  useful_for: [my-app]
internal: _state/internal-domains.txt # required; `internal: none` disables on purpose
local_scopes: [personal] # local items with other scopes trigger a "move to another hub" warning
catalog:
  gh_user: you # account used for repo metadata
  folder_hints: { ui: ui, tools: cli } # bookmark folder → kind
repos:
  dir: _repos.nosync
  depth: 50
  decisions: # or `false`
    { endpoint: https://api.typesafe.ai/v1/systemone, model: jev-1.16.0, accept: 0.8, candidate: 0.5 }
sources:
  - type: chromium-bookmarks
    browser: chrome # chrome | arc | brave | edge | dia, or path: <User Data dir>
    profiles:
      - { dir: Default, name: Personal, label: chrome:personal, scope: personal }
      - { dir: Profile 1, name: Work, label: chrome:work, scope: work }
  - type: github-stars
    accounts:
      - { user: you, label: gh:you, scope: personal }
  - type: inbox-file
    path: ~/Library/Mobile Documents/com~apple~CloudDocs/magnest-inbox.txt
    label: share
    scope: personal
  - type: local-repos
    roots:
      - { label: code, path: ~/code, depth: 3, scope: personal }
    exclude: [node_modules, vendor]
  - type: local-files
    roots:
      - { label: papers, path: ~/Documents/papers, scope: personal }
    exts: [pdf, epub, md]
    max_mb: 500
```

A profile `name` is checked against the browser's `Local State`; a mismatch makes that profile report an error
instead of guessing.

</details>

<details>
<summary><b>Identity and dedupe</b></summary>

| Resource                  | `canonical`                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| Public link               | normalized URL (https, no `www`, no tracking params, GitHub → `owner/repo`, twitter → x.com)          |
| Local repo with a remote  | the remote as https — merges with the same repo from your stars                                       |
| Local repo without remote | `local:<root label>/<relative path>`                                                                  |
| Local file                | `sha256:<content hash>`; moved files keep their card (path updated), deleted ones get `missing: true` |

Nothing is copied into the hub: cards point at local repos and files.

</details>

<details>
<summary><b>Privacy details</b></summary>

- `internal` lists hosts (with subdomains) or `host/path` prefixes such as `github.com/your-company`.
  `magnest collect --dry-run` prints, for every non-default scope, the hosts and GitHub owners that would get
  through, so you can extend the list.
- Keep company material in its own hub (`magnest init ~/work/acme-hub`); `magnest-lookup` searches every
  registered hub and writes only to the active one.

</details>

<details>
<summary><b>Phone capture (iOS Shortcut "Magnest")</b></summary>

Shortcuts → new shortcut **Magnest**, _Show in Share Sheet_ (URLs, Safari pages):

1. _Get URLs from_ Shortcut Input.
2. _Ask for Input_ "Note?" (optional).
3. _Replace Text_ in the note: regular expression `[\t\n\r]+` → a single space.
4. _Format Date_ (ISO 8601, with time zone).
5. _Text_: `URL⇥Note⇥Date` (⇥ = a tab character).
6. _Append to Text File_ `magnest-inbox.txt` in iCloud Drive, _Make New Line_ on.

Point an `inbox-file` source at that file. The newest line may lack a trailing newline; magnest accepts it
when its date column is complete.

</details>

<details>
<summary><b>macOS privacy (TCC) for the scheduled job</b></summary>

The scheduled job runs under launchd, without your Terminal's permissions. If the hub or a source lives in a
protected folder (Desktop, Documents, iCloud Drive) the log shows `Operation not permitted`: give the `deno`
binary Full Disk Access (System Settings → Privacy & Security), then
`launchctl kickstart -k gui/$(id -u)/dev.magnest.<name>`. `install-schedule` checks the first run for this.
Logs: `~/Library/Logs/magnest/<name>.log`.

</details>

## Development

PR titles follow [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`…): PRs
are squash-merged, so the title becomes the commit on `main`. release-please keeps a release PR open with the
next version (bumped in `deno.json` and `.claude-plugin/plugin.json`) and `CHANGELOG.md`; merging it tags the
release and starts the build. `feat` bumps the minor version and `fix` the patch (before 1.0, a breaking
change bumps the minor). After the first release, remove `release-as` from `release-please-config.json`.

```bash
deno task test
deno task magnest <command>      # run from the checkout
```

Adding a source type: `src/sources/<type>.ts`, a case in `src/sources/registry.ts`, an entry in
`config.schema.json`, tests next to the file (`<name>_test.ts`).

The mark (terminal banner, `assets/logo.svg`, `assets/logo.png`, `assets/banner.svg`) is one pixel grid in
`src/banner.ts`: edit `MAGPIE` or `PALETTE`, then `deno run -A assets/logo.ts`. The README demo is a real
recording: `python3 assets/terminal.py --record` (needs asciinema 3), then `python3 assets/terminal.py`.

Releases: see [RELEASING.md](RELEASING.md).

## License

[MIT](LICENSE)
