import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { readInbox } from "./inbox.ts";
import { type ExportParser, readExports } from "./exports.ts";

Deno.test("readInbox parses url, note, date and advances cursor", async () => {
  const dir = await Deno.makeTempDir();
  const f = join(dir, "magnest-inbox.txt");
  await Deno.writeTextFile(
    f,
    "https://a.com/x\tdone\t2026-11-27T09:00:00+07:00\nhttps://b.com/y?utm_source=ig\trun nền\t2026-11-28T09:00:00+07:00\n",
  );
  const r = await readInbox(f, 1);
  assertEquals(r.items.length, 1);
  assertEquals(r.items[0].canonical, "https://b.com/y");
  assertEquals(r.items[0].note, "run nền");
  assertEquals(r.items[0].saved_at, "2026-11-28T09:00:00+07:00");
  assertEquals(r.items[0].seen_in, ["share"]);
  assertEquals(r.items[0].scope, "personal");
  assertEquals(r.cursor, "2");
});

Deno.test("inbox_url_only_line", async () => {
  const dir = await Deno.makeTempDir();
  const f = join(dir, "i.txt");
  await Deno.writeTextFile(f, "https://a.com/x\nxin chào 🙂\n\n");
  const r = await readInbox(f, 0);
  assertEquals(r.items.length, 1);
  assertEquals(r.items[0].note, undefined);
  assertEquals(r.skipped, 1);
  assertEquals(r.cursor, "3"); // 3 newline-terminated lines, blank one included
});

Deno.test("readInbox missing file is empty, not an error", async () => {
  const r = await readInbox("/nonexistent/magnest-inbox.txt", 0);
  assertEquals(r.items, []);
  assertEquals(r.error, undefined);
});

Deno.test("readExports moves recognized files to done and reports unknown ones", async () => {
  const inbox = await Deno.makeTempDir();
  await Deno.writeTextFile(join(inbox, "foo.json"), "{}");
  await Deno.writeTextFile(join(inbox, "fake-export.json"), '["https://c.com/z"]');
  const fake: ExportParser = {
    name: "fake",
    label: "fake:export",
    detect: (file) => file.startsWith("fake-"),
    parse: (text) =>
      (JSON.parse(text) as string[]).map((u) => ({
        url: u,
        canonical: u,
        source: "fake:export",
        seen_in: ["fake:export"],
        scope: "personal" as const,
      })),
  };
  const res = await readExports(inbox, [fake]);
  const ok = res.find((r) => r.label === "fake:export")!;
  assertEquals(ok.items.length, 1);
  await Deno.stat(join(inbox, "done", "fake-export.json"));
  const unknown = res.find((r) => r.error?.includes("unknown export: foo.json"));
  assert(unknown);
  await Deno.stat(join(inbox, "foo.json"));
});

Deno.test("readInbox restarts from top when file was truncated", async () => {
  const dir = await Deno.makeTempDir();
  const f = join(dir, "i.txt");
  await Deno.writeTextFile(f, "https://a.com/x\n");
  const r = await readInbox(f, 5);
  assertEquals(r.items.length, 1);
  assertEquals(r.cursor, "1");
});

Deno.test("readInbox accepts unterminated last line when it has an ISO date", async () => {
  const dir = await Deno.makeTempDir();
  const f = join(dir, "i.txt");
  await Deno.writeTextFile(
    f,
    "https://a.com/x\tn\t2026-11-27T09:00:00+07:00\nhttps://b.com/y\t\t2026-11-28T21:05:00+07:00",
  );
  const r = await readInbox(f, 0);
  assertEquals(r.items.map((i) => i.canonical), ["https://a.com/x", "https://b.com/y"]);
  assertEquals(r.cursor, "2");
  const again = await readInbox(f, Number(r.cursor));
  assertEquals(again.items, []);
});

Deno.test("readInbox still waits on unterminated last line without date", async () => {
  const dir = await Deno.makeTempDir();
  const f = join(dir, "i.txt");
  await Deno.writeTextFile(f, "https://a.com/x\nhttps://b.com/half");
  const r = await readInbox(f, 0);
  assertEquals(r.items.length, 1);
  assertEquals(r.cursor, "1");
});
