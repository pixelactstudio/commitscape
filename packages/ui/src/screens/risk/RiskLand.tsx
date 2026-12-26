import type { Fall, Falls, Land } from "@commitscape/data";
import { useCallback, useMemo } from "react";
import { compact, grouped, many } from "../../format";
import { LandScene, type SceneName, type SceneWords } from "../../lands/LandScene";
import type { ColumnLook } from "../../lands/paint";
import { landOfGround, pathWords } from "../../lands/words";
import type { Route } from "../../route";
import * as to from "../../to";
import { firstName } from "../say";
import { bareGround, groundOf, heldIn, standingOf, takes, type Standing } from "./model";

const LOOKS: Record<Standing, ColumnLook> = {
  stays: { tone: "data-amount-4" },
  goes: { tone: "status-act", flat: true },
  none: { tone: "data-ground", flat: true },
};

const WORDS: Record<Standing, string> = {
  stays: "Somebody Active looks after it",
  goes: "Nobody Active would look after it",
  none: "Nobody Active looks after it",
};

const HEIGHT = 500;
const TOLD_FROM = 60;

/** The land of Risk: what keeps an Active main owner stands, what would lose its last one sinks and turns to rust, what has nobody already lies pale. A change of person moves the columns where they are. */
export function RiskLand({
  land,
  falls,
  chosen,
  you,
  label,
  onOpen,
}: {
  land: Land;
  falls: Falls | null;
  chosen: Fall | null;
  you: boolean;
  label: string;
  onOpen?: (target: Partial<Route>) => void;
}) {
  const ground = useMemo(() => (falls ? groundOf(land, falls) : bareGround(land)), [land, falls]);
  const scene = useMemo(() => landOfGround(ground, 6), [ground]);
  const standing = useMemo(() => standingOf(ground, falls, chosen), [ground, falls, chosen]);
  const goes = falls !== null && takes(falls, chosen);
  const lost = useMemo(
    () => (goes && chosen ? heldIn(chosen, ground.folders) : null),
    [goes, chosen, ground],
  );
  const next = useMemo(
    () => new Map(chosen?.lost.map((f) => [f.path, f.next?.person.name]) ?? []),
    [chosen],
  );
  const told = Math.max(100, land.lines / TOLD_FROM);
  const look = useCallback((i: number) => LOOKS[standing[i]!], [standing]);
  const name = useCallback(
    (i: number): SceneName => {
      const gone = lost?.[i] ?? 0;
      return {
        name: ground.folders[i]!.name,
        detail: gone >= told ? compact(gone) : undefined,
        tone: "text-act",
        quiet: gone < told,
      };
    },
    [ground, lost, told],
  );
  const say = (column: number | null, island: number): SceneWords => {
    const folder = ground.folders[island]!;
    const does = folder.path ? "Click to open the folder" : undefined;
    if (column === null) {
      const gone = lost?.[island] ?? 0;
      return {
        title: folder.name,
        lines: [
          `${many(folder.lines, "line", "lines")} of code`,
          ...(gone > 0 ? [`${grouped(gone)} would have nobody Active`] : []),
          ...(folder.nobody > 0 ? [`${grouped(folder.nobody)} have nobody Active already`] : []),
        ],
        does,
      };
    }
    const c = ground.columns[column]!;
    const words = WORDS[standing[column]!];
    if (c.path === null)
      return {
        title: `Smaller files of ${folder.name}`,
        lines: [`${grouped(Math.round(c.lines))} lines each on average`, words],
        does,
      };
    const after = standing[column] === "goes" ? next.get(c.path) : undefined;
    return {
      ...pathWords(c.path, [
        many(c.lines, "line", "lines"),
        words,
        ...(after ? [`${firstName(after)} knows it next`] : []),
      ]),
      does: "Click to open the file",
    };
  };
  const pick = (column: number | null, island: number) => {
    const path = column === null ? null : ground.columns[column]!.path;
    const folder = ground.folders[island]!.path;
    if (path !== null) onOpen?.(to.file(path));
    else if (folder) onOpen?.(to.folder(folder));
  };
  return (
    <LandScene
      id={`risk ${land.files} ${land.lines}`}
      label={label}
      height={HEIGHT}
      land={scene}
      look={look}
      name={name}
      say={say}
      onPick={onOpen && pick}
      className="-mx-6 -mb-6 w-auto max-sm:mx-0 max-sm:mb-0"
      text={
        <ul>
          {ground.folders.map((f, i) => (
            <li key={f.path}>
              {`${f.name}: ${grouped(f.lines)} lines${
                lost
                  ? `, ${grouped(lost[i] ?? 0)} would have nobody Active without ${you ? "you" : firstName(chosen!.person.name)}`
                  : ""
              }, ${grouped(f.nobody)} have nobody Active already`}
            </li>
          ))}
        </ul>
      }
    />
  );
}
