import type { PlaceCount, Places } from "@commitscape/data";
import { grouped, many } from "../format";
import { Rows } from "../sheet/layout";

function Counts({
  title,
  list,
  other,
  none,
  noneWord,
}: {
  title: string;
  list: PlaceCount[];
  other: number;
  none: number;
  noneWord: string;
}) {
  const rows = [
    ...list.slice(0, 5),
    ...(list.length > 5
      ? [
          {
            name: `${list.length - 5} more`,
            people: list.slice(5).reduce((n, p) => n + p.people, 0),
          },
        ]
      : []),
    ...(other > 0 ? [{ name: "Named by one person each", people: other }] : []),
    ...(none > 0 ? [{ name: noneWord, people: none }] : []),
  ];
  return (
    <div className="flex flex-col gap-1">
      <span className="t-small-m text-ink-2">{title}</span>
      <Rows>
        {rows.map((r) => (
          <div key={r.name} className="flex h-8 items-center gap-3">
            <span className="min-w-0 flex-1 truncate t-body text-ink">{r.name}</span>
            <span className="t-body font-medium text-ink tabular-nums">{grouped(r.people)}</span>
          </div>
        ))}
      </Rows>
    </div>
  );
}

/** Where a repository's Active people say they work and live on their GitHub profiles, in counts only: no one person's company or place is shown. */
export function PlacesBlock({ places }: { places: Places | undefined }) {
  if (!places || places.people === 0) return null;
  if (places.unread)
    return <p className="m-0 t-small text-ink-3">Companies on GitHub profiles: {places.unread}</p>;
  return (
    <div className="flex flex-col gap-3">
      <span className="t-small text-ink-3">
        {`From the GitHub profiles of ${many(places.people, "Active person", "Active people")}${places.people > places.read ? `, ${grouped(places.read)} read` : ""}. Named when two or more give it.`}
      </span>
      <Counts
        title="Company on their profile"
        list={places.companies}
        other={places.other_companies}
        none={places.no_company}
        noneWord="None given"
      />
      <Counts
        title="Location on their profile"
        list={places.locations}
        other={places.other_locations}
        none={places.no_location}
        noneWord="None given"
      />
    </div>
  );
}
