import type { PullsReading } from "@commitscape/data";
import { Spinner } from "../ds";
import { grouped } from "../format";

/** What is said of a read that is not over: how many pull requests are kept, of how many GitHub has when it said, and which come first. */
export function readingWords(reading: PullsReading): string {
  const so =
    reading.of === null
      ? `${grouped(reading.have)} read so far`
      : `${grouped(reading.have)} of ${grouped(reading.of)} read`;
  return `${so}, the newest first${reading.going ? "" : ". The rest is read next"}.`;
}

/** The line at the top of a page of pull requests while they are still read: real numbers, a spinner while it goes on, and a thin bar of how far it has come. Nothing when all of them are read. */
export function ReadingLine({ reading }: { reading: PullsReading | null | undefined }) {
  if (!reading) return null;
  const share =
    reading.of !== null && reading.of > 0 ? Math.min(1, reading.have / reading.of) : null;
  return (
    <div role="status" className="flex flex-col border-b border-line-default">
      <div className="flex min-h-9 items-center gap-2.5 px-6 py-1.5 type-small-13 text-secondary max-sm:px-4">
        <span className="grid size-3.5 shrink-0 place-items-center text-tertiary">
          {reading.going && <Spinner size={14} />}
        </span>
        <span>{readingWords(reading)}</span>
      </div>
      {share !== null && (
        <div aria-hidden className="h-0.5 bg-data-track">
          <div className="h-full bg-primary" style={{ width: `${(share * 100).toFixed(1)}%` }} />
        </div>
      )}
    </div>
  );
}
