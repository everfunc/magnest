const HEAD = "magnest — collect, catalog and look up scattered references";
const GLOBAL =
  "Global: --hub <dir> (else $MAGNEST_HUB, else default_hub in ~/.config/magnest/config.yaml, else cwd).";

/** [command, what it does] in help order. */
export const COMMANDS: [string, string][] = [
  [
    "magnest init [dir] [--name <name>] [--obsidian]",
    "create (or adopt) a hub; never overwrites files; --obsidian adds Bases views and .obsidian/ ignores",
  ],
  ["magnest --version", "print the version"],
  ["magnest show <name> [--json]", "find a card in every hub: path, summary, walkthrough, clone"],
  ["magnest where [--all]", "print the active hub (or all registered hubs as JSON)"],
  ["magnest doctor", "check config, sources, tokens, filters, PATH"],
  ["magnest config", "print the active hub config as JSON"],
  ["magnest collect [--dry-run]", "read every source into the queue"],
  ["magnest queue next <n> [--source <prefix>]", "show the next n queued items"],
  ["magnest queue done <canonical...>", "mark items cataloged"],
  ["magnest queue drop <canonical...> --reason <r>", "drop items, with the reason"],
  ["magnest queue add <url> [--note <t>]", "queue one link by hand"],
  ["magnest validate | schema", "check cards against the hub schema | rewrite _schema.json"],
  ["magnest move <canonical> --to <hub>", "move a card or queued item to another hub"],
  ["magnest clone <owner/repo|url> [--depth <n>]", "clone or update a repo for deep reads, then tag it"],
  ["magnest tag [<owner/repo>... | --all] [--dry-run]", "re-score tags from a clone (evidence + scores)"],
  ["magnest repos [--stale <days>] [--json]", "list clones"],
  ["magnest repos rm <owner/repo>", "delete a clone (the card stays)"],
  ["magnest key [--check]", "paste the decision-model key once (stored in the Keychain) | test it"],
  ["magnest calibrate", "decision-model tags vs your hand-set domains (precision/recall)"],
  [
    "magnest install-skills [--claude] [--codex] [--copy]",
    "link the agent skills (Claude Code: prefer the plugin)",
  ],
  [
    "magnest install-schedule [--uninstall] [--hour <0-23>]",
    "daily collect (launchd; prints a systemd timer on Linux)",
  ],
];

const DESC_COL = 43; // description column when there is room for two columns
const MIN_DESC = 30; // narrower than this and descriptions go under their command

/** Greedy word wrap; a word longer than the line is cut. */
function wrap(text: string, width: number, first: string, rest: string): string[] {
  const out: string[] = [];
  let line = first;
  let empty = true;
  for (let word of text.split(" ").filter(Boolean)) {
    while (word) {
      const room = width - [...line].length - (empty ? 0 : 1);
      if ([...word].length <= room) {
        line += (empty ? "" : " ") + word;
        empty = false;
        word = "";
      } else if (empty) {
        line += word.slice(0, Math.max(1, room));
        word = word.slice(Math.max(1, room));
        out.push(line);
        line = rest;
      } else {
        out.push(line);
        line = rest;
        empty = true;
      }
    }
  }
  if (!empty) out.push(line);
  return out;
}

/** Help text laid out for a terminal `columns` wide: two columns when they fit, else description under command. */
export function usage(columns = 100): string {
  const w = Math.max(columns, 20);
  const out = [...wrap(HEAD, w, "", "  "), ""];
  const pad = " ".repeat(DESC_COL);
  for (const [cmd, desc] of COMMANDS) {
    const fitsLeft = 2 + cmd.length + 2 <= DESC_COL;
    if (w < DESC_COL + MIN_DESC) {
      out.push(...wrap(cmd, w, "  ", "    "), ...wrap(desc, w, "      ", "      "));
      continue;
    }
    const d = wrap(desc, w, pad, pad).map((l) => l.slice(DESC_COL));
    if (fitsLeft) out.push(`  ${cmd}`.padEnd(DESC_COL) + d[0], ...d.slice(1).map((l) => pad + l));
    else out.push(...wrap(cmd, w, "  ", "    "), ...d.map((l) => pad + l));
  }
  out.push("", ...wrap(GLOBAL, w, "", "  "));
  return out.join("\n");
}
