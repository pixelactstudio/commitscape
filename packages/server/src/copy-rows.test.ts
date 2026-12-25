import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { expect, test } from "vite-plus/test";
import { rangesOf, rewriting } from "./copy-rows";

const file = (text: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "rows-")), "rows.tsv");
  writeFileSync(path, text);
  return path;
};

test("the ranges of a file end where lines do and hold all of it once", async () => {
  const text = Array.from({ length: 500 }, (_, i) => `${"x".repeat(i % 97)}${i}\n`).join("");
  const path = file(text);
  for (const most of [1, 2, 3, 7]) {
    const ranges = await rangesOf(path, most, 100);
    expect(ranges).toHaveLength(most);
    const bytes = readFileSync(path);
    const parts = ranges.map((r) => bytes.subarray(r.start, r.end).toString());
    expect(parts.join("")).toBe(text);
    for (const part of parts) expect(part.endsWith("\n")).toBe(true);
  }
});

test("a line longer than a range leaves fewer ranges, and a small or missing file few or none", async () => {
  const long = file(`${"x".repeat(300_000)}\nshort\n`);
  expect(await rangesOf(long, 4, 1000)).toEqual([
    { start: 0, end: 300_001 },
    { start: 300_001, end: 300_007 },
  ]);
  expect(await rangesOf(file("a\nb\n"), 3, 1000)).toEqual([{ start: 0, end: 4 }]);
  expect(await rangesOf(file(""), 3, 1000)).toEqual([]);
  expect(await rangesOf("/nowhere/rows.tsv", 3, 1000)).toEqual([]);
});

test("each line is rewritten or left out, whatever chunks it comes in, and every other byte stays", async () => {
  const text = "1\tпривет\\n🚀\n2\tleft out\n3\tlast";
  const bytes = Buffer.from(text);
  for (const size of [1, 2, 3, 5, 1000]) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size));
    const out: Buffer[] = [];
    const made = Readable.from(chunks, { objectMode: false }).pipe(
      rewriting((line) => (line.startsWith("2") ? null : `9\t${line}`)),
    );
    for await (const chunk of made) out.push(chunk as Buffer);
    expect(Buffer.concat(out).toString()).toBe("9\t1\tпривет\\n🚀\n9\t3\tlast\n");
  }
});
