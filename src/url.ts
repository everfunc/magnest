const DROP_PARAMS = new Set(["fbclid", "gclid", "ref", "ref_src", "igshid", "si"]);

/** Canonical form used for dedupe; null when not an http(s) URL. */
export function canonicalize(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  u.protocol = "https:";
  u.hash = "";
  let host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "twitter.com" || host === "mobile.twitter.com") host = "x.com";
  u.hostname = host;

  if (host === "github.com") {
    const [owner, repo] = u.pathname.split("/").filter(Boolean);
    if (!owner) return "https://github.com";
    if (!repo) return `https://github.com/${owner.toLowerCase()}`;
    return `https://github.com/${owner.toLowerCase()}/${repo.toLowerCase().replace(/\.git$/, "")}`;
  }
  if (host === "x.com") {
    const m = u.pathname.match(/^\/([^/]+)\/status\/(\d+)/);
    if (m) return `https://x.com/${m[1]}/status/${m[2]}`;
  }

  for (const key of [...u.searchParams.keys()]) {
    if (key.startsWith("utm_") || DROP_PARAMS.has(key)) u.searchParams.delete(key);
  }
  const path = u.pathname.replace(/\/+$/, "");
  const query = u.searchParams.toString();
  return `https://${host}${u.port ? ":" + u.port : ""}${path}${query ? "?" + query : ""}`;
}

function kebab(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** File slug: github → owner-repo; else kebab(title) + second-level domain. */
export function slugFor(canonical: string, title?: string): string {
  const u = new URL(canonical);
  if (u.hostname === "github.com") {
    return kebab(u.pathname.split("/").filter(Boolean).join("-"));
  }
  const parts = u.hostname.split(".");
  const sld = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  const base = kebab(title || u.pathname) || "page";
  return `${base}-${kebab(sld)}`.slice(0, 60).replace(/-+$/, "");
}

/** git remote URL (scp-like, ssh://, https) → canonical https URL; null for local paths. */
export function gitRemoteToHttps(remote: string): string | null {
  const r = remote.trim();
  const scp = r.match(/^[\w.-]+@([\w.-]+):(.+)$/);
  if (scp) return canonicalize(`https://${scp[1]}/${scp[2].replace(/\.git$/, "")}`);
  const ssh = r.match(/^ssh:\/\/(?:[\w.-]+@)?([\w.-]+)(?::\d+)?\/(.+)$/);
  if (ssh) return canonicalize(`https://${ssh[1]}/${ssh[2].replace(/\.git$/, "")}`);
  if (/^https?:\/\//.test(r)) {
    const c = canonicalize(r.replace(/\.git$/, ""));
    return c;
  }
  return null;
}
