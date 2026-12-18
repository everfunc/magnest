import type { Env } from "./hub.ts";
import { type DecisionCfg, readKey } from "./jev.ts";
import type { Runner } from "./sources/types.ts";

/** Read a line without echoing it (terminal), or the first line of piped stdin (`pbpaste | magnest key`). */
export async function readSecret(message: string): Promise<string> {
  const enc = new TextEncoder(), dec = new TextDecoder();
  await Deno.stdout.write(enc.encode(message));
  const buf = new Uint8Array(1024);
  if (!Deno.stdin.isTerminal()) {
    let text = "";
    for (let n; (n = await Deno.stdin.read(buf)) !== null && !text.includes("\n");) {
      text += dec.decode(buf.subarray(0, n));
    }
    await Deno.stdout.write(enc.encode("\n"));
    return text.split("\n")[0].trim();
  }
  Deno.stdin.setRaw(true);
  let out = "";
  try {
    for (;;) {
      const n = await Deno.stdin.read(buf);
      if (n === null) break;
      for (const b of buf.subarray(0, n)) {
        if (b === 13 || b === 10) return out.trim();
        if (b === 3) throw new Error("cancelled");
        if (b === 127 || b === 8) out = out.slice(0, -1);
        else if (b >= 32) out += String.fromCharCode(b);
      }
    }
    return out.trim();
  } finally {
    Deno.stdin.setRaw(false);
    await Deno.stdout.write(enc.encode("\n"));
  }
}

/** Store the key in the macOS Keychain item magnest reads (replaces an existing one). */
export async function storeKey(dc: DecisionCfg, key: string, env: Env, run: Runner): Promise<void> {
  if (Deno.build.os !== "darwin" || !dc.keychain) {
    throw new Error(`no Keychain here: set ${dc.key_env} in your shell profile instead`);
  }
  const r = await run("security", [
    "add-generic-password",
    "-U",
    "-a",
    env.USER ?? "magnest",
    "-s",
    dc.keychain,
    "-w",
    key,
  ]);
  if (r.code !== 0) throw new Error(`security add-generic-password: ${r.stderr.trim()}`);
}

/** GET <api>/v1/models with the key: proves the key and the endpoint's host work, sends no repo data. */
export async function checkKey(
  dc: DecisionCfg,
  env: Env,
  run: Runner,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const key = await readKey(dc, env, run);
  if (!key) return `no key: run \`magnest key\` (or set ${dc.key_env})`;
  const url = new URL("/v1/models", dc.endpoint);
  const res = await fetchFn(url, { headers: { authorization: `Bearer ${key}` } });
  if (res.status === 401) return `key rejected by ${url.host} (401)`;
  if (!res.ok) return `${url} → ${res.status}: ${(await res.text()).slice(0, 200)}`;
  const j = await res.json().catch(() => ({})) as { data?: { id?: string }[] };
  const ids = (j.data ?? []).map((m) => m.id).filter(Boolean);
  return `key ok (${url.host})${ids.length ? `; models: ${ids.join(", ")}` : ""}; configured: ${dc.model}`;
}
