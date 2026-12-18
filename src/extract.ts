import type { Runner } from "./sources/types.ts";

/** Text of a local file into outFile for lookup: pdf via pdftotext, md/txt copied, others skipped. */
export async function extractText(
  path: string,
  format: string | undefined,
  outFile: string,
  run: Runner,
): Promise<"ok" | "none" | "skipped"> {
  if (format === "md" || format === "txt") {
    try {
      await Deno.copyFile(path, outFile);
      return "ok";
    } catch {
      return "skipped";
    }
  }
  if (format !== "pdf") return "skipped";
  let r;
  try {
    r = await run("pdftotext", ["-layout", path, outFile]);
  } catch {
    return "skipped"; // pdftotext not installed / not on PATH: optional dependency
  }
  if (r.code !== 0) return "skipped";
  const text = await Deno.readTextFile(outFile).catch(() => "");
  return text.trim() ? "ok" : "none";
}
