import type { TimelineMoment } from "@commitscape/data";
import { compact, date, grouped } from "../format";
import { monthWords, shortDay } from "./time";

export type Picked = { time: number; when: string; title: string; about: string; size: number };

const SIZE: Record<string, number> = {
  first_commit: 1,
  joined: 2,
  quiet: 2,
  left: 3,
  language_shift: 4,
  release: 5,
  stable: 6,
  major: 6,
  cleanup: 7,
  busiest_day: 8,
};

const DAY = 86_400;

function version(name: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(name.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** The Moments that shaped a history, at most `max`, in time order, each with its size (how much it changed the history, for naming the largest on a chart): its first commit, its first and its major releases, a change of main language, its busiest day, its biggest clean-up, someone with a real share leaving or joining, its longest quiet stretch. */
export function pickMoments(timeline: readonly TimelineMoment[], max = 7): Picked[] {
  const out: (Picked & { rank: number })[] = [];
  const add = (
    m: TimelineMoment,
    rank: number,
    title: string,
    about: string,
    when = date(m.time),
    size = SIZE[m.kind] ?? 0,
  ) => out.push({ time: m.time, when, title, about, rank, size });
  const releases = timeline.filter((m) => m.kind === "release" && m.name);
  const firstRelease = releases[0];
  const firstStable = releases.find((m) => {
    const v = version(m.name ?? "");
    return v !== null && v[0] >= 1;
  });
  for (const m of timeline) {
    switch (m.kind) {
      case "first_commit":
        add(m, 0, "First commit", m.person ? `by ${m.person.name}` : "where it starts");
        break;
      case "language_shift":
        add(
          m,
          2,
          `${m.to ?? "A language"} takes over`,
          m.from ? `from ${m.from}` : "the main language",
          monthWords(m.time),
        );
        break;
      case "busiest_day":
        add(
          m,
          3,
          "Busiest day",
          m.count !== null ? `${grouped(m.count)} commits` : "the most commits",
        );
        break;
      case "cleanup":
        add(
          m,
          4,
          "Biggest clean-up",
          m.count !== null ? `${compact(m.count)} lines removed` : "the most lines removed",
          monthWords(m.time),
        );
        break;
      case "left":
        if (m.person) add(m, 6, `${m.person.name} leaves`, "their last commit", monthWords(m.time));
        break;
      case "joined":
        if (m.person) add(m, 7, `${m.person.name} joins`, "their first commit", monthWords(m.time));
        break;
      case "quiet":
        if (m.until !== null)
          add(
            m,
            5,
            "Quiet stretch",
            `${grouped(Math.round((m.until - m.time) / DAY))} days, no commits`,
            `${shortDay(m.time)} – ${shortDay(m.until)}`,
          );
        break;
    }
  }
  if (firstRelease)
    add(
      firstRelease,
      1,
      firstRelease.name ?? "A release",
      "the first release",
      monthWords(firstRelease.time),
      firstRelease === firstStable ? SIZE.stable : SIZE.release,
    );
  if (firstStable && firstStable !== firstRelease)
    add(
      firstStable,
      1,
      firstStable.name ?? "A release",
      "the first stable release",
      monthWords(firstStable.time),
      SIZE.stable,
    );
  const majors = releases.filter((m) => {
    const v = version(m.name ?? "");
    return v !== null && v[0] >= 2 && v[1] === 0 && v[2] === 0;
  });
  for (const m of majors.slice(-2))
    add(m, 6, m.name ?? "A release", "a major release", monthWords(m.time), SIZE.major);
  const quiet = timeline
    .filter((m) => m.kind === "quiet" && m.until !== null)
    .sort((a, b) => (b.until ?? 0) - b.time - ((a.until ?? 0) - a.time))[0];
  const quietDrop = out.filter((m) => m.title === "Quiet stretch" && m.time !== quiet?.time);
  const shifts = out.filter((m) => m.title.endsWith(" takes over"));
  const people = out.filter(
    (m) => m.rank >= 6 && (m.title.endsWith(" leaves") || m.title.endsWith(" joins")),
  );
  const drop = new Set([...shifts.slice(0, -1), ...people.slice(2), ...quietDrop]);
  const seen = new Set<string>();
  return out
    .filter((m) => !drop.has(m))
    .sort((a, b) => a.rank - b.rank || a.time - b.time)
    .filter((m) => {
      const k = `${m.title}@${m.time}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, max)
    .sort((a, b) => a.time - b.time)
    .map((m) => ({ time: m.time, when: m.when, title: m.title, about: m.about, size: m.size }));
}
