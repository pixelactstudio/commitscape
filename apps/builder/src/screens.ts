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

/** Works out the standard screens of a Build's pack with `commitscape screens`, adds the Head Sections `commitscape build` wrote beside it as `sections.json`, and stores them beside the pack under `key`, as one gzipped JSON object the engine service fetches with the pack and answers from without working them out. When the screens fail, it stores the Head Sections alone and throws. Returns how many answers it stored. */
export async function storeScreens(
  run: Runner,
  storage: Storage,
  made: {
    bin: string;
    pack: string;
    dir: string;
    key: string;
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    nice?: number;
    commits?: number;
  },
): Promise<number> {
  const out = join(made.dir, "screens.json");
  const sections = await headSections(made.dir);
  const store = (answers: Record<string, unknown>) =>
    storage.put(made.key, gzipSync(JSON.stringify(answers)), { type: "application/gzip" });
  const memoryMb = peakMb("screens", { commits: made.commits ?? 0, sizeKb: 0 });
  const ran = await run(made.bin, ["screens", made.pack, "--out", out], made.env, made.timeoutMs, {
    ...(made.nice === undefined ? {} : { nice: made.nice }),
    memoryMb,
  });
  if (ran.code !== 0) {
    if (Object.keys(sections).length > 0) await store(sections);
    throw new Error(
      ran.timedOut
        ? "working out the screens took too long"
        : `working out the screens failed: ${ran.stderr.trim().split("\n").at(-1) ?? ""}`,
    );
  }
  const screens = JSON.parse((await readFile(out)).toString("utf8")) as Record<string, unknown>;
  const answers = { ...screens, ...sections };
  await store(answers);
  return Object.keys(answers).length;
}
