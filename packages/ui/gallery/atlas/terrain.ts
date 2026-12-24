import type { AtlasCommitRow, AtlasFileRow, AtlasRows } from "@commitscape/data/universe";
import { FILES, type AtlasFile } from "./files";
import { PEOPLE, type PersonId } from "./history";
import { LIFE, presenceOf, type Member } from "./repository";
import { DAY, END, rnd } from "./random";

const SECOND = 1000;
const YEAR = 365 * DAY;
const MEMBERS = Object.keys(LIFE) as Member[];
const STATE = { Active: 1, Quiet: 2, Gone: 3 } as const;
const ADDED = 0;
const MODIFIED = 1;
const DELETED = 2;

const languageOf = (f: AtlasFile, i: number): [string, string] => {
  if (f.folder === "scripts") return ["Shell", "sh"];
  if (f.part === "messages") return ["JSON", "json"];
  if (f.folder === "render" && i % 9 === 0) return ["CSS", "css"];
  if (i % 17 === 0) return ["Markdown", "md"];
  return ["TypeScript", "ts"];
};

const recentOf = (f: AtlasFile, r: () => number) =>
  f.commits ??
  [
    0,
    2 + Math.floor(r() * 4),
    6 + Math.floor(r() * 7),
    15 + Math.floor(r() * 16),
    40 + Math.floor(r() * 20),
  ][f.heat]!;

/** A sample history for the Terrain, as the Stored Index would give it: the files of Northwind, the commits that made them, and the files that came and went. `copies` repeats the folders to make a large repository. */
export function terrainRows(copies = 1): AtlasRows {
  const r = rnd(4242);
  const alive = (p: Member, t: number) => LIFE[p][0] <= t && t <= LIFE[p][1];
  const someone = (t: number, owner: Member | null): Member => {
    if (owner && alive(owner, t) && r() < 0.62) return owner;
    const here = MEMBERS.filter((p) => alive(p, t));
    return here[Math.floor(r() * here.length)] ?? "jordan";
  };
  const idOf = (p: PersonId) => (Object.keys(PEOPLE) as PersonId[]).indexOf(p) + 1;
  const files: AtlasFileRow[] = [];
  const events: { time: number; person: Member; file: number; kind: number; part: string }[] = [];
  const start = LIFE.tomas[0];
  const partner = FILES.map((f, i) => {
    let best = -1;
    FILES.forEach((g, j) => {
      if (
        j !== i &&
        g.folder === f.folder &&
        g.part === f.part &&
        (best < 0 || g.weight > FILES[best]!.weight)
      )
        best = j;
    });
    return best;
  });
  let id = 0;
  for (let copy = 0; copy < copies; copy++) {
    const top = copy === 0 ? "src" : `packages/p${copy}`;
    const base = id;
    const borns = FILES.map(
      (f) => start + r() ** 1.6 * (END - start - 30 * DAY) * (f.heat >= 3 ? 0.5 : 1),
    );
    FILES.forEach((f, i) => {
      const file = ++id;
      const owner = f.owner === "x" ? null : (f.owner as Member);
      const [language, ext] = languageOf(f, i);
      const name = f.name && copy === 0 ? f.name : `${f.part}-${i}.${ext}`;
      files.push({
        file,
        path: `${top}/${f.folder}/${f.part}/${name}`,
        alive: true,
        role: 0,
        language,
        generated: false,
        lockfile: false,
        lines: f.lines,
        owner: owner ? idOf(owner) : null,
        ownerState: owner ? STATE[presenceOf(owner)] : 0,
      });
      const born = borns[i]!;
      events.push({ time: born, person: someone(born, owner), file, kind: ADDED, part: f.part });
      const older = Math.floor(r() * 6 * (END - YEAR - born > 0 ? 1 : 0));
      for (let k = 0; k < older; k++) {
        const t = born + r() * Math.max(0, END - YEAR - born);
        events.push({ time: t, person: someone(t, owner), file, kind: MODIFIED, part: f.part });
      }
      const recent = recentOf(f, r);
      for (let k = 0; k < recent; k++) {
        const t = Math.max(born + DAY, END - r() * YEAR);
        const person = someone(t, owner);
        events.push({ time: t, person, file, kind: MODIFIED, part: f.part });
        const mate = partner[i]!;
        if (mate >= 0 && f.heat >= 2 && t > borns[mate]! && r() < 0.45)
          events.push({ time: t, person, file: base + mate + 1, kind: MODIFIED, part: f.part });
      }
    });
    const parts = [...new Set(FILES.map((f) => `${f.folder}/${f.part}`))];
    for (let k = 0; k < FILES.length * 0.4; k++) {
      const file = ++id;
      const [folder, part] = parts[Math.floor(r() * parts.length)]!.split("/") as [string, string];
      files.push({
        file,
        path: `${top}/${folder}/${part}/old-${k}.ts`,
        alive: false,
        role: 0,
        language: "TypeScript",
        generated: false,
        lockfile: false,
        lines: null,
      });
      const born = start + r() * (END - start - 200 * DAY);
      const gone = born + (30 + r() * 900) * DAY;
      events.push({ time: born, person: someone(born, null), file, kind: ADDED, part });
      events.push({
        time: Math.min(gone, END - DAY),
        person: someone(gone, null),
        file,
        kind: DELETED,
        part,
      });
    }
  }
  events.sort((a, b) => a.time - b.time);
  const commits: AtlasCommitRow[] = [];
  let open: AtlasCommitRow | null = null;
  let openPart = "";
  for (const e of events) {
    const time = Math.round(e.time / SECOND);
    const person = idOf(e.person);
    if (
      open &&
      open.person === person &&
      openPart === e.part &&
      time - open.time < 6 * 3600 &&
      !open.files.includes(e.file)
    ) {
      (open.files as number[]).push(e.file);
      (open.changes as number[]).push(e.kind);
      continue;
    }
    open = {
      time,
      person,
      bulk: false,
      firstParent: true,
      fix: commits.length % 5 === 2,
      files: [e.file],
      changes: [e.kind],
    };
    openPart = e.part;
    commits.push(open);
  }
  return {
    mainline: true,
    newest: Math.round(END / SECOND),
    commits,
    files,
    people: (Object.keys(PEOPLE) as PersonId[]).map((p, i) => ({
      id: i + 1,
      name: PEOPLE[p],
      login: p,
      bot: false,
    })),
    releases: [],
  };
}
