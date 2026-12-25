import { constants } from "node:fs";
import { copyFile, cp, link, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";

const PASSING = /^(?:tmp_.*|.*\.lock)$/;
const BESIDE_OBJECTS = ["HEAD", "config", "packed-refs", "shallow", "refs", "info"];
export const PACK_PARTS = [".pack", ".rev", ".promisor", ".idx"];
const POINTER = "index.current";
const LASTING = /^(ownership|renames|manifests|registries)$/;

const packDir = (clone: string) => join(clone, ".git", "objects", "pack");

async function linked(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  const entries = await readdir(from, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      if (PASSING.test(entry.name)) return;
      const [there, here] = [join(from, entry.name), join(to, entry.name)];
      if (entry.isDirectory()) await linked(there, here);
      else await link(there, here).catch(() => copyFile(there, here));
    }),
  );
}

/** The packs a clone holds, by name. */
export async function packsIn(clone: string): Promise<Set<string>> {
  const names = await readdir(packDir(clone)).catch(() => []);
  return new Set(names.filter((n) => n.endsWith(".pack")).map((n) => n.slice(0, -".pack".length)));
}

/** Makes one job a view of a kept clone in `into`: its objects as hard links, which git never writes to again, and its own copy of everything else, with no files checked out. Made while holding the repository, it stays whole whatever a Build, a repack or pruning then does to the clone, so its job needs to hold nothing. */
export async function viewClone(clone: string, into: string): Promise<void> {
  const [from, to] = [join(clone, ".git"), join(into, ".git")];
  await linked(join(from, "objects"), join(to, "objects")).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
  await mkdir(to, { recursive: true });
  for (const name of BESIDE_OBJECTS)
    await cp(join(from, name), join(to, name), {
      recursive: true,
      filter: (path) => !PASSING.test(basename(path)),
    }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
    });
}

/** Links the packs a view fetched, those not in `had`, into the clone it is of, for the next job to find there, each one's index last. Called while holding the repository; a clone deleted since takes none. */
export async function givePacks(
  view: string,
  had: ReadonlySet<string>,
  clone: string,
): Promise<number> {
  const into = packDir(clone);
  const found = await readdir(into).catch(() => null);
  if (!found) return 0;
  const there = new Set(found);
  let given = 0;
  for (const name of await packsIn(view)) {
    if (had.has(name) || there.has(`${name}.idx`)) continue;
    for (const part of PACK_PARTS)
      await link(join(packDir(view), name + part), join(into, name + part)).catch(
        (e: NodeJS.ErrnoException) => {
          if (e.code !== "ENOENT" && e.code !== "EEXIST") throw e;
        },
      );
    given++;
  }
  return given;
}

/** Links the packs of a shallow clone into a blobless one of the same repository, which then has the files at HEAD. They are marked as promised, as the blobless clone's own are: they name objects neither clone holds. */
export async function giveShallow(shallow: string, clone: string): Promise<number> {
  for (const name of await packsIn(shallow))
    await writeFile(join(packDir(shallow), `${name}.promisor`), "");
  return givePacks(shallow, new Set(), clone);
}

type Stamps = Map<string, string>;

export type CacheCopy = { root: string; of: string; kept: Stamps; taken: Stamps };

async function stampsOf(root: string): Promise<Stamps> {
  const stamps: Stamps = new Map();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const s = await stat(path);
        stamps.set(relative(root, path), `${s.size} ${s.mtimeMs}`);
      }
    }
  };
  await walk(root);
  return stamps;
}

/** Copies a repository's engine cache to `into` for one job, while holding the repository. The files are copied, never linked, as the engine adds to some of them in place. */
export async function copyCache(of: string, into: string): Promise<CacheCopy> {
  const kept = await stampsOf(of);
  await mkdir(into, { recursive: true });
  for (const path of kept.keys()) {
    await mkdir(dirname(join(into, path)), { recursive: true });
    await copyFile(join(of, path), join(into, path), constants.COPYFILE_FICLONE);
  }
  return { root: into, of, kept, taken: await stampsOf(into) };
}

/** Moves what a job wrote in its copy of an engine cache back into the kept one, while holding the repository: every file when no Build has changed the kept one since, the one naming the current Index last, else only what holds for any later Index as it is named by commits, paths and file versions: who owns each line, which files were renamed, what the manifests declared and what the registries answered. A file of those another job kept meanwhile stays. Says whether the Index's files went back too. */
export async function returnCache(copy: CacheCopy): Promise<boolean> {
  const [now, kept] = [await stampsOf(copy.root), await stampsOf(copy.of)];
  const left = (path: string) => kept.get(path) === copy.kept.get(path);
  const lasting = (path: string) => LASTING.test(basename(path));
  const whole = [...copy.kept.keys(), ...kept.keys()].every((path) => lasting(path) || left(path));
  const back = [...now.keys()]
    .filter((path) => now.get(path) !== copy.taken.get(path))
    .filter((path) => (lasting(path) ? left(path) : whole))
    .sort((a, b) => Number(basename(a) === POINTER) - Number(basename(b) === POINTER));
  for (const path of back) {
    await mkdir(dirname(join(copy.of, path)), { recursive: true });
    await rename(join(copy.root, path), join(copy.of, path));
  }
  if (whole)
    for (const path of copy.taken.keys())
      if (!now.has(path) && left(path)) await rm(join(copy.of, path), { force: true });
  return whole;
}
