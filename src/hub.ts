import { join } from "@std/path";
import { parse, stringify } from "@std/yaml";

export type Env = Record<string, string | undefined>;
export type UserConfig = { default_hub?: string; hubs?: { name: string; path: string }[] };

export const HUB_CONFIG_FILE = "magnest.yaml";

export function expandHome(p: string, env: Env): string {
  return p === "~" || p.startsWith("~/") ? join(env.HOME ?? "", p.slice(1)) : p;
}

export function userConfigPath(env: Env): string {
  const base = env.XDG_CONFIG_HOME || join(env.HOME ?? "", ".config");
  return join(base, "magnest", "config.yaml");
}

export async function loadUserConfig(env: Env): Promise<UserConfig> {
  try {
    return (parse(await Deno.readTextFile(userConfigPath(env))) as UserConfig) ?? {};
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return {};
    throw new Error(`cannot read ${userConfigPath(env)}: ${(e as Error).message}`);
  }
}

export async function saveUserConfig(env: Env, cfg: UserConfig): Promise<void> {
  const p = userConfigPath(env);
  await Deno.mkdir(join(p, ".."), { recursive: true });
  await Deno.writeTextFile(p, stringify(cfg));
}

async function exists(p: string): Promise<boolean> {
  try {
    await Deno.stat(p);
    return true;
  } catch {
    return false;
  }
}

/** --hub flag → MAGNEST_HUB → default_hub in user config → cwd containing magnest.yaml. */
export async function resolveHub(o: { flag?: string; env: Env; cwd: string }): Promise<string> {
  if (o.flag) return expandHome(o.flag, o.env);
  if (o.env.MAGNEST_HUB) return expandHome(o.env.MAGNEST_HUB, o.env);
  const uc = await loadUserConfig(o.env);
  if (uc.default_hub) return expandHome(uc.default_hub, o.env);
  if (await exists(join(o.cwd, HUB_CONFIG_FILE))) return o.cwd;
  throw new Error("no hub found: pass --hub, set MAGNEST_HUB, or run `magnest init <dir>`");
}

export async function listHubs(env: Env): Promise<{ name: string; path: string }[]> {
  return ((await loadUserConfig(env)).hubs ?? []).map((h) => ({ ...h, path: expandHome(h.path, env) }));
}
