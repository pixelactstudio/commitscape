import { createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type pg from "pg";
import { from as copyFrom } from "pg-copy-streams";

export type Range = { start: number; end: number };

export type Rewrite = (line: string) => string | null;

const READ_BYTES = 1 << 18;
const SCAN_BYTES = 1 << 16;
const NEWLINE = 10;

/** Cuts a file of lines into byte ranges of about the same size, at most `most` of them and none much smaller than `least`, each ending where a line does. A file that is missing or empty has none. */
export async function rangesOf(path: string, most: number, least: number): Promise<Range[]> {
  const size = (await stat(path).catch(() => null))?.size ?? 0;
  if (size === 0) return [];
  const parts = Math.min(most, Math.max(1, Math.ceil(size / least)));
  const ends: number[] = [];
  const file = await open(path);
  try {
    const buffer = Buffer.alloc(SCAN_BYTES);
    for (let i = 1; i < parts; i++) {
      let at = Math.max(Math.floor((size * i) / parts), ends.at(-1) ?? 0);
      for (;;) {
        const { bytesRead } = await file.read(buffer, 0, SCAN_BYTES, at);
        const line = buffer.subarray(0, bytesRead).indexOf(NEWLINE);
        at += line >= 0 ? line + 1 : bytesRead;
        if (line >= 0 || bytesRead === 0) break;
      }
      if (at >= size) break;
      ends.push(at);
    }
  } finally {
    await file.close();
  }
  ends.push(size);
  return ends.map((end, i) => ({ start: ends[i - 1] ?? 0, end }));
}

/** Rewrites a stream line by line, leaving out the lines `rewrite` answers null for. The bytes pass through as Latin-1, so what it does not touch comes out as it went in. */
export function rewriting(rewrite: Rewrite): Transform {
  let rest = "";
  const made = (text: string): Buffer | undefined => {
    let out = "";
    for (const line of text.split("\n")) {
      const row = rewrite(line);
      if (row !== null) out += `${row}\n`;
    }
    return out === "" ? undefined : Buffer.from(out, "latin1");
  };
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      const text = rest + chunk.toString("latin1");
      const end = text.lastIndexOf("\n");
      rest = text.slice(end + 1);
      done(null, end < 0 ? undefined : made(text.slice(0, end)));
    },
    flush(done) {
      done(null, rest === "" ? undefined : made(rest));
    },
  });
}

/** Loads a file of `COPY` lines, or one range of it, into a table with `COPY`, each line rewritten on the way, and returns how many rows went in. */
export async function copyRows(
  client: pg.ClientBase,
  into: string,
  path: string,
  rewrite?: Rewrite,
  range?: Range,
): Promise<number> {
  const copying = client.query(copyFrom(`COPY ${into} FROM STDIN`));
  const reading = createReadStream(path, {
    highWaterMark: READ_BYTES,
    ...(range ? { start: range.start, end: range.end - 1 } : {}),
  });
  if (rewrite) await pipeline(reading, rewriting(rewrite), copying);
  else await pipeline(reading, copying);
  return copying.rowCount;
}
