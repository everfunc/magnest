import { canonicalize } from "../url.ts";
import type { QueueItem } from "../store.ts";
import type { SourceResult } from "./types.ts";

/**
 * magnest-inbox.txt: one `url<TAB>note<TAB>ISO date` per line (note/date optional).
 * cursor = number of newline-terminated lines already read; an unterminated last line
 * (Shortcut still appending) is left for the next run.
 */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export async function readInbox(
  path: string,
  cursorLine: number,
  label = "share",
  scope = "personal",
): Promise<SourceResult> {
  let text: string;
  try {
    text = await Deno.readTextFile(path);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return { label, items: [], cursor: String(cursorLine) };
    return { label, items: [], error: `cannot read ${path}: ${(e as Error).message}` };
  }
  const lines = text.split("\n");
  const complete = lines.slice(0, lines.length - 1); // last element is "" or an unterminated line
  // Shortcut "Make New Line" puts the newline before the text, so the newest entry is unterminated:
  // accept it when it is a full record (3rd column is an ISO date); otherwise it may still be mid-append.
  const last = lines[lines.length - 1];
  if (last.trim() && ISO.test(last.split("\t")[2]?.trim() ?? "")) complete.push(last);
  if (cursorLine > complete.length) cursorLine = 0; // file was truncated/replaced: reread, dedupe handles repeats
  const items: QueueItem[] = [];
  let skipped = 0;
  for (const line of complete.slice(cursorLine)) {
    if (!line.trim()) continue;
    const [rawUrl, note, date] = line.split("\t").map((s) => s.trim());
    const canonical = canonicalize(rawUrl);
    if (!canonical) {
      skipped++;
      continue;
    }
    items.push({
      url: rawUrl,
      canonical,
      note: note || undefined,
      saved_at: date || undefined,
      source: label,
      seen_in: [label],
      scope,
    });
  }
  return { label, items, skipped, cursor: String(Math.max(cursorLine, complete.length)) };
}
