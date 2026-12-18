// Release packaging: npm packages and the Homebrew formula from binaries built by `deno compile`.
//   deno run -A scripts/dist.ts npm  <version> <dist>   → <dist>/npm/<package>/ (one per platform + the wrapper)
//   deno run -A scripts/dist.ts brew <version> <dist>   → <dist>/magnest.rb (reads <dist>/magnest-<target>.tar.gz)
import { join } from "@std/path";
import { encodeHex } from "@std/encoding/hex";

export const TARGETS = [
  { target: "aarch64-apple-darwin", os: "darwin", cpu: "arm64" },
  { target: "x86_64-apple-darwin", os: "darwin", cpu: "x64" },
  { target: "aarch64-unknown-linux-gnu", os: "linux", cpu: "arm64" },
  { target: "x86_64-unknown-linux-gnu", os: "linux", cpu: "x64" },
  { target: "x86_64-pc-windows-msvc", os: "win32", cpu: "x64" },
] as const;
type T = (typeof TARGETS)[number];

const SCOPE = "@everfunc";
const REPO = "https://github.com/everfunc/magnest";
const DESC = "Collect, catalog and look up scattered references so you and your agents can use them";
const exe = (t: T) => (t.os === "win32" ? "magnest.exe" : "magnest");
export const platformName = (t: T) => `${SCOPE}/magnest-${t.os}-${t.cpu}`;

export function platformPackage(t: T, version: string) {
  return {
    name: platformName(t),
    version,
    description: `magnest binary for ${t.os}-${t.cpu}`,
    license: "MIT",
    repository: { type: "git", url: `git+${REPO}.git` },
    os: [t.os],
    cpu: [t.cpu],
    ...(t.os === "linux" ? { libc: ["glibc"] } : {}), // musl (Alpine) gets a clear "no prebuilt binary"
    files: [`bin/${exe(t)}`],
  };
}

export function wrapperPackage(version: string) {
  return {
    name: `${SCOPE}/magnest`,
    version,
    description: DESC,
    license: "MIT",
    homepage: REPO,
    repository: { type: "git", url: `git+${REPO}.git` },
    bin: { magnest: "bin/magnest.js", mgn: "bin/magnest.js" },
    files: ["bin/magnest.js"],
    engines: { node: ">=18" },
    optionalDependencies: Object.fromEntries(TARGETS.map((t) => [platformName(t), version])),
  };
}

/** Node/Bun launcher: run the binary from the platform package npm installed. */
export const LAUNCHER = `#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const pkg = "${SCOPE}/magnest-" + process.platform + "-" + process.arch;
let bin;
try {
  bin = require.resolve(pkg + "/bin/magnest" + (process.platform === "win32" ? ".exe" : ""));
} catch {
  console.error("magnest: no prebuilt binary for " + process.platform + "-" + process.arch + " (" + pkg + " is not installed)");
  process.exit(1);
}
const r = spawnSync(bin, process.argv.slice(2), { stdio: "inherit" });
if (r.error) { console.error("magnest: " + r.error.message); process.exit(1); }
if (r.signal) process.kill(process.pid, r.signal);
process.exit(r.status === null ? 1 : r.status);
`;

export function formula(version: string, sha: Record<string, string>): string {
  const url = (t: string) => `${REPO}/releases/download/v${version}/magnest-${t}.tar.gz`;
  const block = (t: string) => `      url "${url(t)}"\n      sha256 "${sha[t]}"`;
  return `class Magnest < Formula
  desc "${DESC}"
  homepage "${REPO}"
  version "${version}"
  license "MIT"

  on_macos do
    on_arm do
${block("aarch64-apple-darwin")}
    end
    on_intel do
${block("x86_64-apple-darwin")}
    end
  end

  on_linux do
    on_arm do
${block("aarch64-unknown-linux-gnu")}
    end
    on_intel do
${block("x86_64-unknown-linux-gnu")}
    end
  end

  def install
    bin.install "magnest"
    bin.install_symlink "magnest" => "mgn"
  end

  test do
    assert_match "magnest", shell_output("#{bin}/magnest --help")
  end
end
`;
}

const json = (o: unknown) => JSON.stringify(o, null, 2) + "\n";

async function npm(version: string, dist: string) {
  const root = new URL("..", import.meta.url).pathname;
  for (const t of TARGETS) {
    const dir = join(dist, "npm", `magnest-${t.os}-${t.cpu}`);
    await Deno.mkdir(join(dir, "bin"), { recursive: true });
    await Deno.copyFile(join(dist, t.target, exe(t)), join(dir, "bin", exe(t)));
    await Deno.chmod(join(dir, "bin", exe(t)), 0o755).catch(() => {});
    await Deno.writeTextFile(join(dir, "package.json"), json(platformPackage(t, version)));
    await Deno.copyFile(join(root, "LICENSE"), join(dir, "LICENSE"));
  }
  const dir = join(dist, "npm", "magnest");
  await Deno.mkdir(join(dir, "bin"), { recursive: true });
  await Deno.writeTextFile(join(dir, "bin", "magnest.js"), LAUNCHER, { mode: 0o755 });
  await Deno.writeTextFile(join(dir, "package.json"), json(wrapperPackage(version)));
  for (const f of ["LICENSE", "README.md"]) await Deno.copyFile(join(root, f), join(dir, f));
}

async function brew(version: string, dist: string) {
  const sha: Record<string, string> = {};
  for (const t of TARGETS.filter((t) => t.os !== "win32")) {
    const bytes = await Deno.readFile(join(dist, `magnest-${t.target}.tar.gz`));
    sha[t.target] = encodeHex(await crypto.subtle.digest("SHA-256", bytes));
  }
  await Deno.writeTextFile(join(dist, "magnest.rb"), formula(version, sha));
}

if (import.meta.main) {
  const [cmd, version, dist] = Deno.args;
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? "") || !dist || !["npm", "brew"].includes(cmd)) {
    console.error("usage: dist.ts npm|brew <version> <dist>");
    Deno.exit(1);
  }
  await (cmd === "npm" ? npm : brew)(version, dist);
}
