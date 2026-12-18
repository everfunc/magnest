import { join } from "@std/path";
import { canonicalize } from "../url.ts";
import type { QueueItem } from "../store.ts";
import type { ChromiumCfg } from "../hubconfig.ts";
import type { Env } from "../hub.ts";
import type { SourceResult } from "./types.ts";

/** "User Data" dir of Chromium-based browsers, relative to $HOME. */
export const BROWSER_PRESETS: Record<string, { darwin?: string; linux?: string }> = {
  chrome: { darwin: "Library/Application Support/Google/Chrome", linux: ".config/google-chrome" },
  brave: {
    darwin: "Library/Application Support/BraveSoftware/Brave-Browser",
    linux: ".config/BraveSoftware/Brave-Browser",
  },
  edge: { darwin: "Library/Application Support/Microsoft Edge", linux: ".config/microsoft-edge" },
  arc: { darwin: "Library/Application Support/Arc/User Data" },
  dia: { darwin: "Library/Application Support/Dia/User Data" },
};

type Node = { type?: string; name?: string; url?: string; children?: Node[] };

function walk(n: Node, path: string[], label: string, scope: string, out: QueueItem[]) {
  if (n.type === "url" && n.url) {
    const canonical = canonicalize(n.url);
    if (!canonical) return;
    out.push({
      url: n.url,
      canonical,
      title: n.name || undefined,
      source: label,
      seen_in: [label],
      scope,
      folder_hint: path.join("/") || undefined,
    });
    return;
  }
  for (const c of n.children ?? []) {
    walk(c, n.type === "folder" && n.name ? [...path, n.name] : path, label, scope, out);
  }
}

export function userDataDir(cfg: ChromiumCfg, env: Env, platform: string = Deno.build.os): string | null {
  if (cfg.path) return cfg.path;
  const rel = cfg.browser ? BROWSER_PRESETS[cfg.browser]?.[platform as "darwin" | "linux"] : undefined;
  return rel ? join(env.HOME ?? "", rel) : null;
}

/** One SourceResult per configured profile whose dir exists. */
export async function readChromium(cfg: ChromiumCfg, env: Env, platform?: string): Promise<SourceResult[]> {
  const dir = userDataDir(cfg, env, platform);
  if (!dir) {
    return [{
      label: cfg.profiles[0].label,
      items: [],
      error: `no path for browser "${cfg.browser}" on this OS`,
    }];
  }
  let names: Record<string, { name?: string }> | undefined;
  let stateError: string | undefined;
  const needNames = cfg.profiles.some((p) => p.name);
  if (needNames) {
    try {
      names = JSON.parse(await Deno.readTextFile(join(dir, "Local State"))).profile?.info_cache ?? {};
    } catch (e) {
      stateError = `cannot read Local State: ${(e as Error).message}`;
    }
  }
  const results: SourceResult[] = [];
  for (const p of cfg.profiles) {
    const file = join(dir, p.dir, "Bookmarks");
    try {
      await Deno.stat(file);
    } catch {
      continue;
    }
    if (p.name && stateError) {
      results.push({ label: p.label, items: [], error: stateError });
      continue;
    }
    const actual = names?.[p.dir]?.name;
    if (p.name && actual !== p.name) {
      results.push({
        label: p.label,
        items: [],
        error: `profile name mismatch: ${p.dir} is "${actual}", expected "${p.name}"`,
      });
      continue;
    }
    try {
      const roots = JSON.parse(await Deno.readTextFile(file)).roots ?? {};
      const items: QueueItem[] = [];
      for (const r of Object.values(roots)) {
        if (r && typeof r === "object") {
          for (const c of (r as Node).children ?? []) walk(c, [], p.label, p.scope, items);
        }
      }
      results.push({ label: p.label, items });
    } catch (e) {
      results.push({
        label: p.label,
        items: [],
        error: `cannot read ${p.dir}/Bookmarks: ${(e as Error).message}`,
      });
    }
  }
  return results;
}
