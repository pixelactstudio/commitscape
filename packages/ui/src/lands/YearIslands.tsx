import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dayStep, yearIslands } from "../drawings/year-islands";
import { A } from "../ds";
import { day, grouped, many } from "../format";
import { LandScene, type SceneLand, type SceneName, type SceneWords } from "./LandScene";

export type YearRepository = {
  owner: string;
  name: string;
  /** Commits and pull requests of each day, the last day last. */
  made: readonly number[];
  /** Reviews of each day. */
  reviewed: readonly number[];
};

const MONTH_DAYS = 30.44;

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** Where somebody worked in 12 months, as land: an island a repository, a hill a month, a column a day they worked there, as tall as what was done that day. Twelve islands at most, the last for the rest together. */
export function YearIslands({
  id,
  repositories,
  end,
  label,
  height,
  className,
}: {
  id: string;
  repositories: readonly YearRepository[];
  /** The day of the last count. */
  end: number;
  label: string;
  height: number;
  className?: string;
}) {
  const islands = useMemo(() => {
    const by = new Map(repositories.map((r) => [`${r.owner}/${r.name}`, r]));
    const names = repositories.map((r) => r.name);
    const shared = new Set(names.filter((n, i) => names.indexOf(n) !== i));
    return yearIslands(
      [...by].map(([name, r]) => ({ name, days: r.made.map((v, i) => v + (r.reviewed[i] ?? 0)) })),
    ).map((i) => {
      const own = by.get(i.name) ?? null;
      const name = own && !shared.has(own.name) ? own.name : i.name;
      return { ...i, id: i.name, own, name, worked: i.days.filter((v) => v > 0).length };
    });
  }, [repositories]);
  const { land, days } = useMemo(() => {
    const at: { island: number; day: number; count: number }[] = islands.flatMap((i, island) =>
      i.days.flatMap((count, day) => (count > 0 ? [{ island, day, count }] : [])),
    );
    const scene: SceneLand = {
      islands: islands.map((i) => ({
        id: i.id,
        letters: i.name.length + grouped(i.total).length,
      })),
      columns: at.map((d) => ({
        island: d.island,
        part: String(Math.floor((d.day - islands[d.island]!.days.length) / MONTH_DAYS)),
        lines: d.count * 100,
      })),
    };
    return { land: scene, days: at };
  }, [islands]);
  const tallest = useMemo(() => {
    const sorted = days.map((d) => d.count).sort((a, b) => a - b);
    return Math.max(1, sorted[Math.floor((sorted.length - 1) * 0.985)] ?? 1);
  }, [days]);
  const look = useCallback(
    (i: number) => {
      const step = dayStep(days[i]!.count, tallest);
      return { tone: `data-amount-${step === 3 ? 2 : step}` };
    },
    [days, tallest],
  );
  const name = useCallback(
    (i: number): SceneName => ({ name: islands[i]!.name, detail: grouped(islands[i]!.total) }),
    [islands],
  );
  const say = (column: number | null, island: number): SceneWords => {
    const { own, name: title, total, worked } = islands[island]!;
    const does = own ? "Click to open the repository" : undefined;
    const told = (made: number, reviewed: number) => [
      ...(made > 0
        ? [many(made, "commit, pull request or issue", "commits, pull requests and issues")]
        : []),
      ...(reviewed > 0 ? [many(reviewed, "review", "reviews")] : []),
    ];
    if (column !== null) {
      const d = days[column]!;
      const length = islands[island]!.days.length;
      return {
        title: `${title}, ${day(end - (length - 1) + d.day)}`,
        lines: own
          ? told(own.made[d.day] ?? 0, own.reviewed[d.day] ?? 0)
          : [many(d.count, "contribution", "contributions")],
        does,
      };
    }
    return {
      title: islands[island]!.id,
      lines: [
        ...(own
          ? told(sum(own.made), sum(own.reviewed))
          : [many(total, "contribution", "contributions")]),
        `On ${many(worked, "day", "days")} of 12 months`,
      ],
      does,
    };
  };
  const link = useRef<HTMLAnchorElement>(null);
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!target) return;
    link.current?.click();
    setTarget(null);
  }, [target]);
  return (
    <>
      <LandScene
        id={id}
        label={label}
        height={height}
        land={land}
        look={look}
        name={name}
        say={say}
        onPick={(_, island) => {
          const own = islands[island]?.own;
          if (own) setTarget(`/gh/${own.owner}/${own.name}`);
        }}
        className={className}
        text={
          <ul>
            {islands.map((i) => (
              <li key={i.id}>
                {`${i.name}: ${grouped(i.total)} contributions on ${many(i.worked, "day", "days")}`}
              </li>
            ))}
          </ul>
        }
      />
      <A ref={link} href={target ?? "/"} hidden tabIndex={-1} aria-hidden />
    </>
  );
}
