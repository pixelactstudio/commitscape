import { useMemo } from "react";
import { day, grouped } from "../format";
import { FilesLand } from "./FilesLand";
import { dayStep, yearFiles, yearIslands, type YearRepo } from "./year-islands";

export type YearIslandsProps = {
  repos: readonly YearRepo[];
  end: number;
  label: string;
  you?: boolean;
  width?: number;
  height: number;
  onSelect?: (repo: string) => void;
  still?: boolean;
  names?: boolean;
};

/**
 * Where somebody worked in 12 months: an island a repository, a column a day they worked there, as
 * tall as what was done that day, on one scale. Twelve islands at most.
 */
export function YearIslands(props: YearIslandsProps) {
  const { repos, end, you, label, height, onSelect, names = true } = props;
  const islands = useMemo(() => yearIslands(repos), [repos]);
  const { files, tallest } = useMemo(() => yearFiles(islands), [islands]);
  const few = files.length < 40;
  const total = (name: string) => islands.find((i) => i.name === name)?.total ?? 0;
  return (
    <FilesLand
      files={files}
      width={props.width}
      height={height}
      label={label}
      still={props.still}
      layout={{ turn: 0.6, gap: 3.5, tallest }}
      top={names ? 36 : 4}
      bottom={names ? 22 : 4}
      rise={few || islands.length > 8 ? 34 : 58}
      maxCell={9}
      tone={(i, l) => {
        const count = l.columns[i]!.lines;
        if (you) return count > tallest * 0.5 ? "data-you-line" : "data-you";
        return `data-amount-${dayStep(count, tallest)}`;
      }}
      names={
        names
          ? (island, l) => ({
              name: l.islands[island]!.name,
              detail: grouped(total(l.islands[island]!.name)),
            })
          : undefined
      }
      describe={(i, l) => {
        const column = l.columns[i]!;
        const file = files[column.files[0]!]!;
        return {
          title: `${file.folder}, ${day(end - 363 + file.day)}`,
          detail: `${grouped(column.lines)} contributions`,
        };
      }}
      onSelect={onSelect && ((column) => onSelect(files[column[0]!]!.folder))}
      text={
        <ul>
          {islands.map((i) => (
            <li key={i.name}>{`${i.name}: ${grouped(i.total)} contributions`}</li>
          ))}
        </ul>
      }
    />
  );
}
