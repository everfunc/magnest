import { exists, walk } from "@std/fs";
import { isAbsolute, join } from "@std/path";
import { extract } from "@std/front_matter/yaml";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { HubConfig } from "./hubconfig.ts";
import { type Env, expandHome } from "./hub.ts";
import { buildSchema, deepReadHeading } from "./schema.ts";

// YAML turns bare dates into Date objects; the schema talks about strings.
const plain = (v: unknown): unknown =>
  v instanceof Date
    ? v.toISOString().slice(0, 10)
    : Array.isArray(v)
    ? v.map(plain)
    : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
    : v;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Resource files (skipping dirs that start with _ or .) that break the merged schema or the level-2 rule. */
export async function validateHub(
  hub: string,
  cfg: HubConfig,
  env: Env = { HOME: Deno.env.get("HOME") },
): Promise<{ file: string; errors: string[] }[]> {
  const check = new Ajv2020({ allErrors: true }).compile(buildSchema(cfg));
  const heading = deepReadHeading(cfg.language);
  const headingRe = new RegExp(`^${escape(heading)}`, "m");
  const bad: { file: string; errors: string[] }[] = [];
  for await (const e of walk(hub, { exts: [".md"], includeDirs: false, skip: [/\/[_.][^/]*\//] })) {
    const text = await Deno.readTextFile(e.path);
    let attrs: Record<string, unknown>, body: string;
    try {
      ({ attrs, body } = extract<Record<string, unknown>>(text));
    } catch (err) {
      bad.push({ file: e.path, errors: [`frontmatter: ${(err as Error).message.split("\n")[0]}`] });
      continue;
    }
    const errors: string[] = [];
    if (!check(plain(attrs))) {
      for (const er of check.errors ?? []) {
        errors.push(`${er.instancePath || er.params?.missingProperty || "/"} ${er.message}`);
      }
    }
    if (attrs.level === 2 && !headingRe.test(body)) errors.push(`level 2 needs ${heading}`);
    const wt = (attrs.walkthrough as { path?: unknown } | undefined)?.path;
    if (typeof wt === "string") {
      const p = expandHome(wt, env);
      if (!(await exists(isAbsolute(p) ? p : join(hub, p)))) errors.push(`walkthrough not found: ${wt}`);
    }
    if (errors.length) bad.push({ file: e.path, errors });
  }
  return bad;
}
