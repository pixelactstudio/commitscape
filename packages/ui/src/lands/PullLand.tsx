import { useCallback, useMemo } from "react";
import type { LandFile } from "../drawings/land";
import { grouped, many } from "../format";
import { LandScene, type SceneLand, type SceneName } from "./LandScene";
import type { ColumnLook } from "./paint";
import { pathWords } from "./words";

export type PullLandFile = LandFile & {
  name: string;
  changed?: boolean;
  mine?: boolean;
  pin?: boolean;
};

export type PullLandProps = {
  files: readonly PullLandFile[];
  label: string;
  height: number;
  onSelect?: (file: number) => void;
  className?: string;
};

/** Where one pull request lands: only the folders it touches, the files it changes standing out, in your colour where you are the main owner, and the ones it changes most with their names. */
export function PullLand({ files, label, height, onSelect, className }: PullLandProps) {
  const folders = useMemo(() => {
    const by = new Map<string, { name: string; files: number; changed: number }>();
    for (const f of files) {
      const own = by.get(f.folder) ?? { name: f.folder, files: 0, changed: 0 };
      own.files++;
      if (f.changed) own.changed++;
      by.set(f.folder, own);
    }
    return [...by.values()];
  }, [files]);
  const land = useMemo((): SceneLand => {
    const at = new Map(folders.map((f, i) => [f.name, i]));
    return {
      islands: folders.map((f) => ({ id: f.name, letters: f.name.length + 16 })),
      columns: files.map((f) => ({ island: at.get(f.folder)!, part: f.region, lines: f.lines })),
    };
  }, [files, folders]);
  const pins = useMemo(
    () => files.flatMap((f, column) => (f.pin ? [{ column, name: f.name }] : [])),
    [files],
  );
  const look = useCallback(
    (i: number): ColumnLook => {
      const f = files[i]!;
      return { tone: !f.changed ? "data-ground" : f.mine ? "data-you" : "data-amount-5" };
    },
    [files],
  );
  const name = useCallback(
    (i: number): SceneName => ({
      name: folders[i]!.name,
      detail: `${grouped(folders[i]!.changed)} of ${many(folders[i]!.files, "file", "files")}`,
    }),
    [folders],
  );
  return (
    <LandScene
      id={`pull ${label} ${files.length}`}
      label={label}
      height={height}
      land={land}
      look={look}
      name={name}
      pins={pins}
      say={(column, island) => {
        if (column === null) {
          const { name: title, changed, files: all } = folders[island]!;
          return {
            title,
            lines: [`It changes ${grouped(changed)} of ${many(all, "file", "files")}`],
          };
        }
        const f = files[column]!;
        return {
          ...pathWords(f.id, [
            many(f.lines, "line", "lines"),
            f.changed
              ? f.mine
                ? "It changes this file of yours"
                : "It changes this file"
              : "It leaves this file alone",
          ]),
          does: onSelect ? "Click to open the file" : undefined,
        };
      }}
      onPick={onSelect && ((column) => column !== null && onSelect(column))}
      className={className}
      text={
        <ul>
          {files
            .filter((f) => f.changed)
            .map((f) => (
              <li key={f.id}>{`${f.id}${f.mine ? ", yours" : ""}`}</li>
            ))}
        </ul>
      }
    />
  );
}
