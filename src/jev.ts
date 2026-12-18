import { dirname, fromFileUrl, join } from "@std/path";
import type { Env } from "./hub.ts";
import type { Runner } from "./sources/types.ts";

/**
 * Tier 2: a decision model (TypeSafe Jev or any API with the same shape) answers one yes/no
 * ("noul") question per tag in a closed vocabulary. It returns probabilities, never text, and can
 * only answer for tags we offer, so it cannot invent tags.
 */
export type DecisionCfg = {
  endpoint: string;
  model: string;
  /** Environment variable holding the key; checked first. */
  key_env: string;
  /** macOS Keychain service name (generic password); checked when the env var is empty. */
  keychain?: string;
  accept: number;
  candidate: number;
};

export const DEFAULT_DECISIONS: DecisionCfg = {
  endpoint: "https://api.typesafe.ai/v1/systemone",
  model: "jev-1.16.0",
  key_env: "TYPESAFE_API_KEY",
  keychain: "typesafe-api",
  accept: 0.8,
  candidate: 0.5,
};

export type Vocab = { version: string; tags: Record<string, string> };
export type NoulResult = { model: string; probs: Record<string, number>; input_tokens: number };
type Fetch = typeof fetch;

const DEFAULT_VOCAB = join(dirname(fromFileUrl(import.meta.url)), "..", "templates", "tag-vocab.json");
/** Questions per request; the API's own cap is not documented, so stay small. */
const BATCH = 12;

/** Engine vocabulary; the hub's file adds tags or rewrites a definition. */
export async function loadVocab(hubVocabPath: string): Promise<Vocab> {
  type File = { version?: number; tags?: Record<string, string> };
  const base = JSON.parse(await Deno.readTextFile(DEFAULT_VOCAB)) as File;
  let hub: File = {};
  try {
    hub = JSON.parse(await Deno.readTextFile(hubVocabPath));
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw new Error(`${hubVocabPath}: ${(e as Error).message}`);
  }
  return {
    version: `default@${base.version}` + (hub.version ? `+hub@${hub.version}` : ""),
    tags: { ...base.tags, ...hub.tags },
  };
}

/** The key, or null. Never logged or stored. */
export async function readKey(cfg: DecisionCfg, env: Env, run: Runner): Promise<string | null> {
  const v = env[cfg.key_env]?.trim();
  if (v) return v;
  if (!cfg.keychain || Deno.build.os !== "darwin") return null;
  const r = await run("security", ["find-generic-password", "-s", cfg.keychain, "-w"]).catch(() => null);
  return r?.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

/**
 * What the model reads: only public facts about the repo, kept short (extra detail lowers accuracy).
 * The README is untrusted text; the model can only return probabilities for our questions.
 */
export function buildState(p: {
  name: string;
  description?: string;
  topics: string[];
  tags: string[];
  deps: string[];
  readme: string;
}): string {
  const readme = p.readme
    .replace(/<[^>]+>/g, " ") // html, badges
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 3500);
  return [
    `Repository: ${p.name}`,
    p.description ? `Description: ${p.description}` : "",
    p.topics.length ? `Topics: ${p.topics.join(", ")}` : "",
    p.tags.length ? `Detected stack: ${p.tags.join(", ")}` : "",
    p.deps.length ? `Main dependencies: ${p.deps.slice(0, 30).join(", ")}` : "",
    `README (start):\n${readme}`,
  ].filter(Boolean).join("\n");
}

async function post(cfg: DecisionCfg, key: string, body: unknown, fetchFn: Fetch): Promise<Response> {
  for (let attempt = 0;; attempt++) {
    const res = await fetchFn(cfg.endpoint, {
      method: "POST",
      headers: { "authorization": `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 2) return res;
    await res.body?.cancel();
    const after = Number(res.headers.get("retry-after"));
    await new Promise((r) => setTimeout(r, after > 0 ? Math.min(after, 10) * 1000 : 500 * 2 ** attempt));
  }
}

/** One noul question per tag; returns tag → probability. Throws on API errors (callers decide). */
export async function askNoul(
  cfg: DecisionCfg,
  key: string,
  state: string,
  vocab: Record<string, string>,
  fetchFn: Fetch = fetch,
): Promise<NoulResult> {
  const tags = Object.keys(vocab);
  const out: NoulResult = { model: cfg.model, probs: {}, input_tokens: 0 };
  for (let i = 0; i < tags.length; i += BATCH) {
    const batch = tags.slice(i, i + BATCH);
    // Question names are q0, q1…: tag ids contain ":" which a key format might not allow.
    const questions = Object.fromEntries(
      batch.map((
        t,
        j,
      ) => [`q${j}`, { type: "noul", instructions: `Is this true of the repository? ${vocab[t]}` }]),
    );
    const res = await post(cfg, key, { model: cfg.model, state, questions }, fetchFn);
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      throw new Error(
        `decision API ${res.status}${res.status === 401 ? " (key missing or invalid)" : ""}: ${detail}`,
      );
    }
    const j = await res.json() as {
      model?: string;
      answers?: Record<string, { noul?: number }>;
      usage?: { input_tokens?: number };
    };
    batch.forEach((t, k) => {
      const p = j.answers?.[`q${k}`]?.noul;
      if (typeof p === "number" && p >= 0 && p <= 1) out.probs[t] = p;
    });
    out.model = j.model ?? out.model;
    out.input_tokens += j.usage?.input_tokens ?? 0;
  }
  return out;
}
