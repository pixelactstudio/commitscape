import type { YearOfPeople } from "@commitscape/data";
import { Key, PaneHeader } from "../../ds";
import { joinedNote, joinedTitle } from "./words";

const TALLEST = 104;

/** Who came and who left each year: the year of their first commit above the line, of their last below. */
export function JoinedPane({
  years,
  anchorYear,
}: {
  years: readonly YearOfPeople[];
  anchorYear: number;
}) {
  const most = Math.max(1, ...years.flatMap((y) => [y.joined, y.left]));
  const tall = (n: number) => Math.max(n > 0 ? 3 : 0, Math.round((n / most) * TALLEST));
  const every = years.length > 10 ? Math.ceil(years.length / 10) : 1;
  return (
    <>
      <PaneHeader
        title={joinedTitle(years)}
        note="People by the year of their first commit, and of their last."
      />
      <ol className="flex gap-1" aria-label="Who joined and who left, by year">
        {years.map((y, i) => {
          const named = (years.length - 1 - i) % every === 0;
          return (
            <li key={y.year} className="flex min-w-0 flex-1 flex-col items-center">
              <span className="sr-only">
                {y.year}: {y.joined} joined, {y.left} left
              </span>
              <span aria-hidden className="flex h-30.5 w-full flex-col items-center justify-end">
                {y.joined > 0 && (
                  <span className="pb-px type-label-12-medium text-primary">{y.joined}</span>
                )}
                <span
                  className="w-full max-w-7.5 rounded-[1.5px] bg-data-amount-4"
                  style={{ height: tall(y.joined) }}
                />
              </span>
              <span aria-hidden className="my-px h-px w-full bg-line-strong" />
              <span aria-hidden className="flex h-30.5 w-full flex-col items-center">
                <span
                  className="w-full max-w-7.5 rounded-[1.5px] bg-data-old-1"
                  style={{ height: tall(y.left) }}
                />
                {y.left > 0 && (
                  <span className="pt-0.5 type-label-12-medium text-primary">{y.left}</span>
                )}
              </span>
              <span aria-hidden className="h-4 pt-px type-label-12 text-tertiary">
                {named ? y.year : ""}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex gap-4">
        <Key tone="amount">Joined</Key>
        <Key tone="old">Left</Key>
      </div>
      <p className="type-small-13 text-tertiary">{joinedNote(years, anchorYear)}</p>
    </>
  );
}
