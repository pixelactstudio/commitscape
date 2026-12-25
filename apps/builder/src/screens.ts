import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Storage } from "@commitscape/server";
import { peakMb } from "./admission";
import type { Runner } from "./run";

async function headSections(dir: string): Promise<Record<string, unknown>> {
  const text = await readFile(join(dir, "sections.json")).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  return text ? (JSON.parse(text.toString("utf8")) as Record<string, unknown>) : {};
}

export type Screens = { answers: Record<string, unknown>; failure: Error | null };

/** Works out the standard screens of a Build's pack with `commitscape screens` and adds the Head Sections `commitscape build` wrote beside it as `sections.json`. When the screens fail, the answer is the Head Sections alone and why. */
export async function makeScreens(
  run: Runner,
  made: {
    bin: string;
    pack: string;
    dir: string;
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    nice?: number;
    commits?: number;
  },
): Promise<Screens> {
  const out = join(made.dir, "screens.json");
  const sections = await headSections(made.dir);
  const memoryMb = peakMb("screens", { commits: made.commits ?? 0, sizeKb: 0 });
  const ran = await run(made.bin, ["screens", made.pack, "--out", out], made.env, made.timeoutMs, {
    ...(made.nice === undefined ? {} : { nice: made.nice }),
    memoryMb,
  });
  if (ran.code !== 0)
    return {
      answers: sections,
      failure: new Error(
        ran.timedOut
          ? "working out the screens took too long"
          : `working out the screens failed: ${ran.stderr.trim().split("\n").at(-1) ?? ""}`,
      ),
    };
  const screens = JSON.parse((await readFile(out)).toString("utf8")) as Record<string, unknown>;
  return { answers: { ...screens, ...sections }, failure: null };
}

/** Stores what `makeScreens` made beside the pack under `key`, as one gzipped JSON object the engine service fetches with the pack and answers from without working them out. Returns how many answers it stored, and throws when the screens failed, once the Head Sections are stored. */
export async function storeScreens(storage: Storage, key: string, made: Screens): Promise<number> {
  const count = Object.keys(made.answers).length;
  if (count > 0 || !made.failure)
    await storage.put(key, gzipSync(JSON.stringify(made.answers)), { type: "application/gzip" });
  if (made.failure) throw made.failure;
  return count;
}
