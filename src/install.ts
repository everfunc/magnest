import { copy, exists } from "@std/fs";
import { basename, DELIMITER, dirname, fromFileUrl, join } from "@std/path";
import type { Env } from "./hub.ts";
import type { HubConfig } from "./hubconfig.ts";
import type { Runner } from "./sources/types.ts";

type Print = (...a: unknown[]) => void;
type Target = "claude" | "codex";

const REPO = join(dirname(fromFileUrl(import.meta.url)), "..");
const SKILL_DIRS: Record<Target, string> = { claude: ".claude/skills", codex: ".agents/skills" };
const MARKER = ".magnest"; // written into copied skill dirs so a later install may replace them

/** null: nothing there; true: a link to some checkout's skills/<name> or a copy we marked; false: someone else's. */
async function ours(p: string, name: string): Promise<boolean | null> {
  let st: Deno.FileInfo;
  try {
    st = await Deno.lstat(p);
  } catch {
    return null; // nothing there
  }
  if (st.isSymlink) {
    const target = (await Deno.readLink(p)).replace(/\/$/, "");
    return target.endsWith(`/skills/${name}`); // also a dangling link left after the repo moved
  }
  return await Deno.stat(join(p, MARKER)).then(() => true, () => false);
}

/** Link (or copy) every <repo>/skills/<name> into each agent's skill dir. Returns installed paths. */
export async function installSkills(repo: string, targets: Target[], copyFiles: boolean, home: string) {
  const names: string[] = [];
  for await (const e of Deno.readDir(join(repo, "skills"))) if (e.isDirectory) names.push(e.name);
  const plan = targets.flatMap((t) =>
    names.map((n) => ({
      name: n,
      src: join(repo, "skills", n),
      dest: join(home, SKILL_DIRS[t], `magnest-${n}`),
    }))
  );
  for (const { name, dest } of plan) {
    if ((await ours(dest, name)) === false) {
      throw new Error(`${dest} exists and was not installed by magnest; remove it first`);
    }
  }
  for (const { name, src, dest } of plan) {
    await Deno.mkdir(dirname(dest), { recursive: true });
    if ((await ours(dest, name)) === true) await Deno.remove(dest, { recursive: true });
    if (copyFiles) {
      await copy(src, dest);
      await Deno.writeTextFile(join(dest, MARKER), "installed by magnest install-skills --copy\n");
    } else {
      await Deno.symlink(src, dest);
    }
  }
  return plan.map((p) => p.dest);
}

export async function installSkillsCmd(
  args: Record<string, unknown>,
  env: Env,
  print: Print,
): Promise<number> {
  const targets: Target[] = [];
  if (args.claude) targets.push("claude");
  if (args.codex) targets.push("codex");
  const done = await installSkills(
    REPO,
    targets.length ? targets : ["claude", "codex"],
    !!args.copy || Deno.build.standalone, // a compiled binary's skills live in a temp dir: copy, never link
    env.HOME ?? "",
  );
  for (const d of done) print(`installed ${d}`);
  return 0;
}

/** argv that runs this magnest: deno + main.ts from source, else the compiled binary (via the stable Homebrew link). */
export function selfExec(execPath = Deno.execPath(), standalone = Deno.build.standalone): string[] {
  if (!standalone) return [execPath, "run", "-A", join(REPO, "main.ts")];
  const brew = /^(.*)\/Cellar\/[^/]+\/[^/]+\/bin\/([^/]+)$/.exec(execPath);
  return [brew ? `${brew[1]}/bin/${brew[2]}` : execPath];
}

export const scheduleLabel = (cfg: HubConfig) => `dev.magnest.${cfg.name}`;

const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function launchdPlist(
  o: { label: string; hub: string; hour: number; home: string; exec: string[]; path: string },
) {
  const log = `${o.home}/Library/Logs/magnest/${o.label.replace("dev.magnest.", "")}.log`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(o.label)}</string>
  <key>ProgramArguments</key>
  <array>
${o.exec.map((a) => `    <string>${xml(a)}</string>`).join("\n")}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>MAGNEST_HUB</key><string>${xml(o.hub)}</string>
    <key>HOME</key><string>${xml(o.home)}</string>
    <key>PATH</key><string>${xml(o.path)}</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>${o.hour}</integer><key>Minute</key><integer>0</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
}

export function systemdUnits(o: { name: string; hub: string; hour: number; exec: string[] }) {
  const service = `[Unit]
Description=magnest collect (${o.name})

[Service]
Type=oneshot
Environment=MAGNEST_HUB=${o.hub}
ExecStart=${o.exec.join(" ")}
`;
  const timer = `[Unit]
Description=magnest collect daily (${o.name})

[Timer]
OnCalendar=*-*-* ${String(o.hour).padStart(2, "0")}:00:00
Persistent=true

[Install]
WantedBy=timers.target
`;
  return { service, timer };
}

export async function installScheduleCmd(
  hub: string,
  cfg: HubConfig,
  args: Record<string, unknown>,
  env: Env,
  print: Print,
  run: Runner,
): Promise<number> {
  const hour = args.hour === undefined ? 9 : Number(args.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error("--hour must be 0-23");
  const label = scheduleLabel(cfg);
  const home = env.HOME ?? "";
  const exec = [...selfExec(), "collect"];
  if (Deno.build.os === "linux") {
    const { service, timer } = systemdUnits({ name: cfg.name, hub, hour, exec });
    print(`# ~/.config/systemd/user/magnest-${cfg.name}.service\n${service}`);
    print(`# ~/.config/systemd/user/magnest-${cfg.name}.timer\n${timer}`);
    print(`systemctl --user daemon-reload && systemctl --user enable --now magnest-${cfg.name}.timer`);
    return 0;
  }
  if (Deno.build.os !== "darwin") throw new Error(`install-schedule: ${Deno.build.os} is not supported yet`);
  const plistPath = join(home, "Library/LaunchAgents", `${label}.plist`);
  const domain = `gui/${Deno.uid()}`;
  await run("launchctl", ["bootout", `${domain}/${label}`]);
  if (args.uninstall) {
    await Deno.remove(plistPath).catch(() => {});
    print(`uninstalled ${label}`);
    return 0;
  }
  const gh = (await run("/usr/bin/which", ["gh"])).stdout.trim();
  const path = [dirname(Deno.execPath()), gh ? dirname(gh) : "", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
    .filter(Boolean).join(":");
  await Deno.mkdir(dirname(plistPath), { recursive: true });
  await Deno.mkdir(join(home, "Library/Logs/magnest"), { recursive: true });
  await Deno.writeTextFile(plistPath, launchdPlist({ label, hub, hour, home, exec, path }));
  const b = await run("launchctl", ["bootstrap", domain, plistPath]);
  if (b.code !== 0) throw new Error(`launchctl bootstrap: ${b.stderr.trim()}`);
  const log = join(home, "Library/Logs/magnest", `${cfg.name}.log`);
  print(`installed ${label} (daily ${hour}:00 + at login); log: ${log}`);
  // RunAtLoad ran it once under launchd, which does not have Terminal's privacy permissions.
  await new Promise((r) => setTimeout(r, 20_000));
  const tail = await Deno.readTextFile(log).catch(() => "");
  if (tail.includes("Operation not permitted")) {
    print(`!! macOS privacy (TCC) blocked the launchd run. Give ${selfExec()[0]} Full Disk Access:`);
    print(
      `   System Settings > Privacy & Security > Full Disk Access, then: launchctl kickstart -k ${domain}/${label}`,
    );
    return 1;
  }
  print(tail.trim().split("\n").slice(-3).join("\n") || "(no log yet)");
  return 0;
}

/** Is `magnest` on PATH? If not, the one line that puts Deno's install dir there for the user's shell. */
export async function pathCheck(
  env: Env,
  standalone = Deno.build.standalone,
  execPath = Deno.execPath(),
): Promise<{ ok: boolean; msg: string }> {
  for (const d of (env.PATH ?? "").split(DELIMITER).filter(Boolean)) {
    for (const name of Deno.build.os === "windows" ? ["magnest.exe", "magnest.cmd"] : ["magnest"]) {
      const p = join(d, name);
      if (await exists(p)) return { ok: true, msg: p };
    }
  }
  const home = env.HOME ?? "";
  // a downloaded binary lives wherever it was unpacked; deno install -g writes to ~/.deno/bin
  const dir = standalone ? dirname(execPath) : join(env.DENO_INSTALL_ROOT ?? join(home, ".deno"), "bin");
  const shown = home && dir.startsWith(home + "/") ? "$HOME" + dir.slice(home.length) : dir;
  const shell = basename(env.SHELL ?? "");
  const fix = shell === "fish"
    ? `fish_add_path ${shown}`
    : `echo 'export PATH="${shown}:$PATH"' >> ${
      shell === "bash" ? "~/.bashrc" : shell === "zsh" ? "~/.zshrc" : "<your shell profile>"
    }`;
  return {
    ok: false,
    msg: `not on PATH (it is in ${dir}); run: ${fix}, then open a new terminal`,
  };
}
