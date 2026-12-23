import { compact, grouped } from "../format";
import { FilesLand, type FilesLandProps } from "./FilesLand";
import type { Land, LandFile } from "./land";

export type Standing = "stays" | "goes" | "none";

export type TakenAwayProps = Pick<
  FilesLandProps,
  "width" | "height" | "layout" | "land" | "keep" | "top" | "bottom" | "rise" | "maxCell" | "label"
> & {
  files: readonly (LandFile & { name?: string })[];
  standing: (file: number) => Standing;
  named?: number;
  note?: (files: readonly number[]) => string | undefined;
  onSelect?: (files: readonly number[]) => void;
};

const TONES: Record<Standing, string> = {
  stays: "data-amount-4",
  goes: "status-act",
  none: "data-ground",
};

function columnStanding(
  land: Land,
  column: number,
  standing: (file: number) => Standing,
): Standing {
  const count: Record<Standing, number> = { stays: 0, goes: 0, none: 0 };
  for (const i of land.columns[column]!.files) count[standing(i)]++;
  return count.stays >= count.goes && count.stays >= count.none
    ? "stays"
    : count.goes >= count.none
      ? "goes"
      : "none";
}

const WORDS: Record<Standing, string> = {
  stays: "Its main owner is Active",
  goes: "Nobody Active would look after it",
  none: "Nobody Active looks after it",
};

/**
 * The land with somebody taken away: what keeps an Active main owner stands, what would lose its
 * last one lies flat in rust, and what has nobody already is a pale bed. A change of person sinks
 * and raises the columns where they are.
 */
export function TakenAway(props: TakenAwayProps) {
  const { files, standing, named = 10_000, note, onSelect, ...land } = props;
  const lost = (l: Land, island: number) =>
    l.islands[island]!.columns.reduce(
      (sum, i) =>
        sum +
        l.columns[i]!.files.reduce(
          (a, f) => a + (standing(f) === "goes" && !files[f]!.deleted ? files[f]!.lines : 0),
          0,
        ),
      0,
    );
  const goes = files.reduce(
    (a, f, i) => a + (!f.deleted && standing(i) === "goes" ? f.lines : 0),
    0,
  );
  return (
    <FilesLand
      {...land}
      files={files}
      tone={(i, l) => {
        const stands = columnStanding(l, i, standing);
        return { fill: TONES[stands], keep: stands === "goes" };
      }}
      flat={(i, l) => columnStanding(l, i, standing) !== "stays"}
      names={(island, l) => {
        const lines = lost(l, island);
        const big = lines >= named;
        return {
          name: l.islands[island]!.name,
          detail: big ? compact(lines) : undefined,
          quiet: !big,
          detailTone: "text-act",
        };
      }}
      describe={(i, l) => {
        const c = l.columns[i]!;
        const first = files[c.files[0]!]!;
        return {
          title:
            c.files.length === 1
              ? (first.name ?? first.id)
              : `${grouped(c.files.length)} files of ${l.islands[c.island]!.name}`,
          detail: [
            WORDS[columnStanding(l, i, standing)],
            `${grouped(c.lines * c.files.length)} lines`,
            note?.(c.files),
          ]
            .filter(Boolean)
            .join(". "),
        };
      }}
      onSelect={onSelect}
      text={
        <p>{`${grouped(goes)} lines would have no Active main owner. Every folder says how many of its lines.`}</p>
      }
    />
  );
}
