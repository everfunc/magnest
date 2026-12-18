import { canonicalize } from "../url.ts";
import type { QueueItem, Scope } from "../store.ts";
import { denoRunner, type Runner, type SourceResult } from "./types.ts";

export type GithubAccount = { user: string; label: string; scope: Scope };

type Star = {
  starred_at: string;
  repo: { html_url: string; full_name: string; description?: string | null };
};

/** Stars newer than cursors[label], per account; a failing account doesn't stop the others. */
export async function readGithub(
  accounts: GithubAccount[],
  cursors: Record<string, string>,
  run: Runner = denoRunner,
): Promise<SourceResult[]> {
  const results: SourceResult[] = [];
  for (const acc of accounts) {
    try {
      const tok = await run("gh", ["auth", "token", "--user", acc.user]);
      if (tok.code !== 0) throw new Error(`gh auth token --user ${acc.user}: ${tok.stderr.trim()}`);
      const api = await run(
        "gh",
        [
          "api",
          "--paginate",
          "-H",
          "Accept: application/vnd.github.star+json",
          "user/starred?per_page=100",
          "--jq",
          ".[]",
        ],
        { GH_TOKEN: tok.stdout.trim() },
      );
      if (api.code !== 0) throw new Error(`gh api user/starred (${acc.user}): ${api.stderr.trim()}`);
      const since = cursors[acc.label] ?? "";
      let max = since;
      const items: QueueItem[] = [];
      for (const line of api.stdout.split("\n")) {
        if (!line.trim()) continue;
        const s = JSON.parse(line) as Star;
        if (s.starred_at <= since) continue;
        const canonical = canonicalize(s.repo.html_url);
        if (!canonical) continue;
        if (s.starred_at > max) max = s.starred_at;
        items.push({
          url: s.repo.html_url,
          canonical,
          title: s.repo.full_name,
          note: s.repo.description || undefined,
          source: acc.label,
          seen_in: [acc.label],
          scope: acc.scope,
          saved_at: s.starred_at,
        });
      }
      results.push({ label: acc.label, items, cursor: max || undefined });
    } catch (e) {
      results.push({ label: acc.label, items: [], error: (e as Error).message });
    }
  }
  return results;
}
