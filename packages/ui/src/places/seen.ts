import type { PersonDays, PrivateShow } from "@commitscape/data";

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

export const totalOf = (days: PersonDays) =>
  sum(days.made) + sum(days.reviewed) + days.unnamed.made + days.unnamed.reviewed;

export const repositoriesOf = (days: PersonDays) =>
  days.repositories.length + days.others.repositories + days.unnamed.repositories;

const listed = (names: readonly string[]) =>
  names.length > 3
    ? `${names.length} private repositories`
    : names.length === 1
      ? names[0]!
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const REST: Record<PrivateShow, string> = {
  hidden: "Others do not learn that anything is missing.",
  counts: "Others see how many, never which.",
  named: "Those who can open them see their names.",
};

/** What the person sees of their own year that somebody else does not, in one or two sentences; null when both see the same. */
export function betweenWords(
  theirs: PersonDays,
  yours: PersonDays,
  show: PrivateShow,
): string | null {
  const more = totalOf(yours) - totalOf(theirs);
  if (more <= 0) return null;
  const shown = new Set(theirs.repositories.map((r) => `${r.owner}/${r.name}`));
  const names = yours.repositories
    .filter((r) => r.private && !shown.has(`${r.owner}/${r.name}`))
    .map((r) => r.name);
  const where = names.length ? ` are in ${listed(names)}.` : " are not shown to them.";
  return `The ${more.toLocaleString("en-US")} between${where} ${REST[show]}`;
}

const SLOTS = 364;

/** The last twelve months as one ring: each day at its place in the calendar year. */
export function ringOf(days: PersonDays) {
  const slots = new Array<number>(SLOTS).fill(0);
  days.made.forEach((made, i) => {
    const day = days.firstDay + i;
    const year = new Date(day * 86_400_000).getUTCFullYear();
    const slot = (day - Math.floor(Date.UTC(year, 0, 1) / 86_400_000)) % SLOTS;
    slots[slot]! += made + (days.reviewed[i] ?? 0);
  });
  const last = days.firstDay + days.made.length - 1;
  return {
    year: new Date(last * 86_400_000).getUTCFullYear(),
    total: sum(slots),
    days: slots,
  };
}
