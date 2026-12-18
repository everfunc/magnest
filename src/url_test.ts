import { assertEquals } from "@std/assert";
import { canonicalize, gitRemoteToHttps, slugFor } from "./url.ts";

Deno.test("canonicalize github strips tree, query, fragment, www, case", () => {
  assertEquals(
    canonicalize("http://www.github.com/Baserow/baserow/tree/main?utm_source=x#readme"),
    "https://github.com/baserow/baserow",
  );
  assertEquals(canonicalize("https://github.com/a/b.git"), "https://github.com/a/b");
});

Deno.test("canonicalize twitter to x status", () => {
  assertEquals(canonicalize("https://twitter.com/u/status/123?s=20"), "https://x.com/u/status/123");
});

Deno.test("canonicalize drops tracking params and trailing slash", () => {
  assertEquals(
    canonicalize("https://example.com/post/?fbclid=1&ref=hn&id=7"),
    "https://example.com/post?id=7",
  );
});

Deno.test("canonicalize rejects non-http", () => {
  assertEquals(canonicalize("chrome://settings"), null);
  assertEquals(canonicalize("not a url"), null);
});

Deno.test("slugFor github and site", () => {
  assertEquals(slugFor("https://github.com/baserow/baserow"), "baserow-baserow");
  assertEquals(slugFor("https://magicui.design/docs", "Magic UI Docs"), "magic-ui-docs-magicui");
});

Deno.test("slugFor strips vietnamese diacritics", () => {
  assertEquals(slugFor("https://example.com/a", "Học Đường"), "hoc-duong-example");
});

Deno.test("gitRemoteToHttps handles ssh, scp-like and https remotes", () => {
  assertEquals(gitRemoteToHttps("git@github.com:a/b.git"), "https://github.com/a/b");
  assertEquals(gitRemoteToHttps("ssh://git@github.com/a/b.git"), "https://github.com/a/b");
  assertEquals(gitRemoteToHttps("https://gitlab.com/g/p.git"), "https://gitlab.com/g/p");
  assertEquals(gitRemoteToHttps("/local/path/repo"), null);
});
