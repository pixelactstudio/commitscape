import type { Fall, Falls, Land, PersonParts } from "@commitscape/data";
import { useCallback, useMemo } from "react";
import { compact, grouped, many } from "../../format";
import { LandScene, type SceneName, type SceneWords } from "../../lands/LandScene";
import type { ColumnLook } from "../../lands/paint";
import { landOfGround, pathWords } from "../../lands/words";
import { inWindow } from "../people/words";
import { groundOf, heldIn, whoseOf, type Ground, type Whose } from "../risk/model";

/** The whole code and what one person is the main owner of in it. */
export type Whole = { land: Land; falls: Falls; fall: Fall };

export type PersonLandProps = {
  /** The whole code; "loading" until it is read, null where a Report has only the files of the person's parts. */
  whole: Whole | "loading" | null;
  parts: PersonParts;
  /** "You", or their first name. */
  who: string;
  you: boolean;
  window: string;
  height: number;
  onFile: (path: string) => void;
  onPlace: (folder: string) => void;
  /** Where a folder opens, in words: "Terrain" or "Files". */
  place: string;
};

/** The files of a person's parts as a land of their own, an island a part. */
export function groundOfParts(parts: PersonParts): Ground {
  return {
    folders: parts.parts.map(({ part }, at) => ({
      at,
      path: part.folder,
      name: part.folder.replace(/\/$/, ""),
      lines: part.lines,
      nobody: 0,
      pieces: 0,
      smaller: 0,
    })),
    columns: parts.parts.flatMap(({ part, land }, folder) =>
      land.map((f) => ({
        folder,
        path: f.path,
        part: f.path.slice(part.folder.length).split("/").slice(0, -1).join("/"),
        lines: f.lines,
        person: f.person,
        active: f.state === "active",
      })),
    ),
  };
}

const PALE: ColumnLook = { tone: "data-ground" };

/** Where one person's code lies in the whole of it: every folder is an island, what they are the main owner of stands in colour, the rest is pale. */
export function PersonLand({
  whole,
  parts,
  who,
  you,
  window,
  height,
  onFile,
  onPlace,
  place,
}: PersonLandProps) {
  const id = parts.person.id;
  const all = whole === "loading" ? null : whole;
  const ground = useMemo(
    () =>
      whole === "loading" ? null : whole ? groundOf(whole.land, whole.falls) : groundOfParts(parts),
    [whole, parts],
  );
  const scene = useMemo(() => ground && landOfGround(ground, 6), [ground]);
  const held = useMemo(
    () => (all && ground ? heldIn(all.fall, ground.folders) : null),
    [all, ground],
  );
  const whose = useMemo((): Whose[] => {
    if (!ground) return [];
    if (all) return whoseOf(ground, all.fall, parts.state === "active");
    return ground.columns.map((c) => (c.person === id ? "theirs" : "other"));
  }, [ground, all, parts.state, id]);
  const names = useMemo(() => new Map(all?.land.people.map((p) => [p.id, p.name]) ?? []), [all]);
  const commits = useMemo(
    () =>
      new Map(
        (all ? all.land.land : parts.parts.flatMap((p) => p.land)).map((f) => [f.path, f.commits]),
      ),
    [all, parts.parts],
  );
  const look = useCallback(
    (i: number): ColumnLook =>
      whose[i] === "theirs" ? { tone: you ? "data-you" : "data-amount-5" } : PALE,
    [whose, you],
  );
  const name = useCallback(
    (i: number): SceneName => {
      const folder = ground!.folders[i]!;
      const lines = held ? held[i]! : folder.lines;
      return {
        name: folder.name,
        detail: lines > 0 ? compact(lines) : undefined,
        quiet: lines === 0,
      };
    },
    [ground, held],
  );
  const say = (column: number | null, island: number): SceneWords => {
    const folder = ground!.folders[island]!;
    const does = folder.path ? `Click to open it in ${place}` : undefined;
    if (column === null) {
      const lines = held?.[island];
      return {
        title: folder.name,
        lines: [
          many(folder.lines, "line", "lines"),
          ...(lines === undefined
            ? []
            : [
                lines > 0
                  ? `${grouped(lines)} of them ${you ? "yours" : `are ${who}’s`}`
                  : `None of them ${you ? "yours" : `are ${who}’s`}`,
              ]),
        ],
        does,
      };
    }
    const c = ground!.columns[column]!;
    const theirs = whose[column] === "theirs";
    const mainly = theirs ? (you ? "You are the main owner" : `${who} is the main owner`) : null;
    if (c.path === null)
      return {
        title: `Smaller files of ${folder.name}`,
        lines: [
          `${grouped(Math.round(c.lines))} lines each on average`,
          mainly ?? "Other people look after them",
        ],
        does,
      };
    const other = c.person === null ? undefined : names.get(c.person);
    return {
      ...pathWords(c.path, [
        many(c.lines, "line", "lines"),
        `${many(commits.get(c.path) ?? 0, "commit", "commits")} ${inWindow(window)}`,
        mainly ?? (other ? `${other} is the main owner` : "It has no main owner"),
      ]),
      does: "Click to open the file",
    };
  };
  return (
    <LandScene
      id={`person ${id} ${parts.lines_all}`}
      label={`Where ${you ? "your" : `${who}’s`} code lies`}
      height={height}
      land={scene}
      look={look}
      name={name}
      say={say}
      onPick={(column, island) => {
        const path = column === null ? null : ground!.columns[column]!.path;
        const folder = ground!.folders[island]!.path;
        if (path !== null) onFile(path);
        else if (folder) onPlace(folder);
      }}
      text={
        <ul>
          {ground?.folders.map((f, i) => (
            <li key={f.path}>
              {`${f.name}: ${grouped(f.lines)} lines${held ? `, ${grouped(held[i]!)} of them ${you ? "yours" : `${who}’s`}` : ""}`}
            </li>
          ))}
        </ul>
      }
    />
  );
}
