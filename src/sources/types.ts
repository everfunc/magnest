import type { QueueItem } from "../store.ts";

/** Result of reading one source (one Dia profile, one GitHub account, the inbox…). */
export type SourceResult = {
  label: string;
  items: QueueItem[];
  error?: string;
  cursor?: string;
  /** Lines/records ignored because they were malformed. */
  skipped?: number;
};

/** Runs an external command (gh). Injected in tests. */
export type Runner = (
  cmd: string,
  args: string[],
  env?: Record<string, string>,
) => Promise<{ code: number; stdout: string; stderr: string }>;

export const denoRunner: Runner = async (cmd, args, env) => {
  const out = await new Deno.Command(cmd, { args, env, stdout: "piped", stderr: "piped" }).output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
};
