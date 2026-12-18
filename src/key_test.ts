import { assert, assertEquals } from "@std/assert";
import { checkKey, storeKey } from "./key.ts";
import { DEFAULT_DECISIONS } from "./jev.ts";
import type { Runner } from "./sources/types.ts";

const dc = { ...DEFAULT_DECISIONS, endpoint: "https://api.example.test/v1/systemone" };
const noKeychain: Runner = () => Promise.resolve({ code: 44, stdout: "", stderr: "" });

Deno.test("storeKey replaces the Keychain item magnest reads", async () => {
  if (Deno.build.os !== "darwin") return;
  const calls: string[][] = [];
  await storeKey(dc, "k-123", { USER: "me" }, (cmd, args) => {
    calls.push([cmd, ...args]);
    return Promise.resolve({ code: 0, stdout: "", stderr: "" });
  });
  assertEquals(calls, [[
    "security",
    "add-generic-password",
    "-U",
    "-a",
    "me",
    "-s",
    "typesafe-api",
    "-w",
    "k-123",
  ]]);
});

Deno.test("checkKey hits /v1/models on the endpoint's host and reports 401 plainly", async () => {
  let seen = "";
  const ok = ((u: URL, init: RequestInit) => {
    seen = `${u} ${(init.headers as Record<string, string>).authorization}`;
    return Promise.resolve(Response.json({ data: [{ id: "jev-latest" }] }));
  }) as unknown as typeof fetch;
  const msg = await checkKey(dc, { TYPESAFE_API_KEY: "k" }, noKeychain, ok);
  assertEquals(seen, "https://api.example.test/v1/models Bearer k");
  assert(msg.startsWith("key ok") && msg.includes("jev-latest"));
  const denied = (() => Promise.resolve(new Response("", { status: 401 }))) as unknown as typeof fetch;
  assert((await checkKey(dc, { TYPESAFE_API_KEY: "k" }, noKeychain, denied)).includes("401"));
  assert((await checkKey(dc, {}, noKeychain, ok)).startsWith("no key"));
});
