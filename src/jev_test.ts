import { assert, assertEquals, assertRejects } from "@std/assert";
import { askNoul, buildState, DEFAULT_DECISIONS, readKey } from "./jev.ts";
import { mergeTier2, type TagResult } from "./tags.ts";
import { sweep } from "./calibrate.ts";

const dc = { ...DEFAULT_DECISIONS, endpoint: "https://example.test/v1/systemone" };

/** Fake decision API: answers every question with probs[i % probs.length]; records bodies. */
function fakeApi(probs: number[], statuses: number[] = []) {
  const bodies: { questions: Record<string, { type: string; instructions: string }> }[] = [];
  let call = 0;
  const f = ((_url: string, init: RequestInit) => {
    const status = statuses[call++] ?? 200;
    if (status !== 200) {
      return Promise.resolve(new Response("busy", { status, headers: { "retry-after": "0" } }));
    }
    const body = JSON.parse(init.body as string);
    bodies.push(body);
    const answers = Object.fromEntries(
      Object.keys(body.questions).map((q, i) => [q, { type: "noul", noul: probs[i % probs.length] }]),
    );
    return Promise.resolve(Response.json({ model: "jev-1.16.0", answers, usage: { input_tokens: 100 } }));
  }) as typeof fetch;
  return { f, bodies };
}

Deno.test("askNoul: one noul per tag, batched, mapped back to tags; retries 429", async () => {
  const vocab = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`domain:t${i}`, `definition ${i}`]));
  const api = fakeApi([0.9, 0.1], [429]);
  const r = await askNoul(dc, "k", "state", vocab, api.f);
  assertEquals(api.bodies.map((b) => Object.keys(b.questions).length), [12, 2]);
  assertEquals(api.bodies[0].questions.q0.type, "noul");
  assert(api.bodies[0].questions.q3.instructions.includes("definition 3"));
  assertEquals([r.probs["domain:t0"], r.probs["domain:t1"], r.probs["domain:t13"]], [0.9, 0.1, 0.1]);
  assertEquals([r.model, r.input_tokens], ["jev-1.16.0", 200]);
});

Deno.test("askNoul: 401 is an error that names the key, after no retries", async () => {
  const api = fakeApi([0.5], [401]);
  await assertRejects(
    () => askNoul(dc, "k", "s", { "domain:a": "x" }, api.f),
    Error,
    "key missing or invalid",
  );
});

Deno.test("readKey: env first; never invents one", async () => {
  const noKeychain = () => Promise.resolve({ code: 44, stdout: "", stderr: "not found" });
  assertEquals(await readKey(dc, { TYPESAFE_API_KEY: " abc " }, noKeychain), "abc");
  assertEquals(await readKey(dc, {}, noKeychain), null);
});

Deno.test("buildState strips html, images and code, and caps the README", () => {
  const s = buildState({
    name: "o/r",
    topics: ["iac"],
    tags: ["lang:typescript"],
    deps: ["effect"],
    readme: '<p align="center"><img src="x"></p>\n![badge](b.svg)\n```ts\nsecret()\n```\n' +
      "word ".repeat(2000),
  });
  assert(!s.includes("<img") && !s.includes("badge") && !s.includes("secret()"));
  assert(s.includes("Topics: iac") && s.includes("Detected stack: lang:typescript"));
  assert(s.length < 4000);
});

Deno.test("mergeTier2: model can accept, propose or dispute, never removes a rule-accepted tag", () => {
  const t1: TagResult = {
    accepted: ["domain:infra", "lang:typescript"],
    candidates: [{ tag: "domain:agent", score: 0.4, evidence: ["topic:agents"] }],
    unmapped: [],
    rules_version: "t",
  };
  const r = mergeTier2(
    t1,
    { "domain:infra": 0.2, "domain:agent": 0.85, "domain:ai": 0.6, "domain:db": 0.1 },
    {
      accept: 0.8,
      candidate: 0.5,
    },
  );
  assertEquals(r.accepted, ["domain:agent", "domain:infra", "lang:typescript"]);
  assertEquals(r.candidates.map((c) => [c.tag, c.score]), [["domain:ai", 0.6]]);
  assertEquals(r.disputed, ["domain:infra"]);
});

Deno.test("sweep: precision/recall per threshold", () => {
  const rows = sweep([
    { labels: ["domain:agent"], probs: { "domain:agent": 0.9, "domain:db": 0.6 } },
    { labels: ["domain:db"], probs: { "domain:agent": 0.2, "domain:db": 0.4 } },
  ], [0.5, 0.8]);
  assertEquals(rows.map((r) => [r.threshold, r.tp, r.fp, r.fn]), [[0.5, 1, 1, 1], [0.8, 1, 0, 1]]);
  assertEquals([rows[1].precision, rows[1].recall], [1, 0.5]);
});
