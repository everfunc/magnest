import { basename, join } from "@std/path";
import { loadCatalog } from "./catalog.ts";
import { appendQueue, queueDone, readQueue } from "./store.ts";

/** Move one entry (card file or queued item) from one hub to another; refuses if the target has it. */
export async function moveEntry(fromHub: string, toHub: string, canonical: string): Promise<void> {
  if (!(await Deno.stat(join(toHub, "magnest.yaml")).then(() => true, () => false))) {
    throw new Error(`${toHub} is not a hub (no magnest.yaml); run \`magnest init ${toHub}\` first`);
  }
  await moveExtracted(fromHub, toHub, canonical, true);
  const target = await loadCatalog(toHub);
  if (target.has(canonical) || (await readQueue(toHub)).some((q) => q.canonical === canonical)) {
    throw new Error(`${canonical} already exists in ${toHub}`);
  }
  const file = (await loadCatalog(fromHub)).get(canonical);
  if (file) {
    const dest = join(toHub, basename(file));
    if (await Deno.stat(dest).then(() => true, () => false)) throw new Error(`${dest} already exists`);
    await Deno.copyFile(file, dest);
    await Deno.remove(file);
    await moveExtracted(fromHub, toHub, canonical);
    return;
  }
  const item = (await readQueue(fromHub)).find((q) => q.canonical === canonical);
  if (!item) throw new Error(`${canonical} not found in ${fromHub}`);
  await appendQueue(toHub, [item]);
  await queueDone(fromHub, [canonical]);
  await moveExtracted(fromHub, toHub, canonical);
}

/** Move _state/extracted/<hash>.md along with a local-file entry (dryCheck: only verify nothing collides). */
async function moveExtracted(fromHub: string, toHub: string, canonical: string, dryCheck = false) {
  if (!canonical.startsWith("sha256:")) return;
  const name = `${canonical.slice(7)}.md`;
  const src = join(fromHub, "_state", "extracted", name);
  if (!(await Deno.stat(src).then(() => true, () => false)) || dryCheck) return;
  await Deno.mkdir(join(toHub, "_state", "extracted"), { recursive: true });
  await Deno.copyFile(src, join(toHub, "_state", "extracted", name));
  await Deno.remove(src);
}
