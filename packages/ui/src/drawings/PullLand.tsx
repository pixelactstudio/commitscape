import { useMemo } from "react";
import { grouped } from "../format";
import { FilesLand } from "./FilesLand";
import type { LandFile } from "./land";

export type PullLandFile = LandFile & {
  name: string;
  changed?: boolean;
  mine?: boolean;
  pin?: boolean;
};

export type PullLandProps = {
  files: readonly PullLandFile[];
  label: string;
  width?: number;
  height: number;
  onSelect?: (files: readonly number[]) => void;
};

/**
 * Where one pull request lands: only the folders it touches, the files it changes standing out, in
 * your colour where you are the main owner, and the ones it changes most with their names.
 */
export function PullLand(props: PullLandProps) {
  const { files, label, height, onSelect } = props;
  const pins = useMemo(
    () => files.flatMap((f, file) => (f.pin ? [{ file, label: f.name }] : [])),
    [files],
  );
  const count = (folder: string, changed: boolean) =>
    files.filter((f) => f.folder === folder && (!changed || f.changed) && !f.deleted).length;
  return (
    <FilesLand
      files={files}
      width={props.width}
      height={height}
      label={label}
      layout={{ turn: 3.14, gap: 3 }}
      top={48}
      bottom={28}
      maxCell={28}
      pins={pins}
      tone={(i, l) => {
        const members = l.columns[i]!.files.map((f) => files[f]!);
        if (!members.some((f) => f.changed)) return "data-ground";
        const fill = members.some((f) => f.changed && f.mine) ? "data-you" : "data-amount-6";
        return { fill, keep: true };
      }}
      names={(island, l) => {
        const name = l.islands[island]!.name;
        return {
          name,
          detail: `${grouped(count(name, true))} of ${grouped(count(name, false))} files`,
        };
      }}
      describe={(i, l) => {
        const column = l.columns[i]!;
        const first = files[column.files[0]!]!;
        const changed = column.files.some((f) => files[f]!.changed);
        return {
          title: column.files.length === 1 ? first.name : `${grouped(column.files.length)} files`,
          detail: `${changed ? "It changes" : "It leaves alone"}, ${grouped(column.lines)} lines`,
        };
      }}
      onSelect={onSelect}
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
