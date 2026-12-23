import type { Crowd } from "@commitscape/data";

export type Presence = "active" | "quiet" | "gone";

/** What of People is in its address. */
export type PeopleState = {
  all: boolean;
  find: string;
  state: Presence;
  year: number | null;
  more: number;
};

export const THOUSANDS = 1000;

/** Whether the list asked for reaches past the people the crowd answer already holds Lives of. */
export function needsDirectory(
  crowd: Pick<Crowd, "people" | "lives">,
  view: PeopleState,
): boolean {
  if (crowd.people >= THOUSANDS)
    return view.find !== "" || view.year !== null || view.more > 0;
  return (view.all || view.find !== "") && crowd.people > crowd.lives.length;
}

export const matches = (find: string, name: string, login: string | null): boolean => {
  const wanted = find.trim().toLowerCase();
  return name.toLowerCase().includes(wanted) || !!login?.toLowerCase().includes(wanted);
};

export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
