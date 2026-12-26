import { areaUnder } from "../drawings/curve";

export type RepositoryTileProps = {
  weeks: readonly number[] | null;
  size?: number;
  label?: string;
  className?: string;
};

/** A repository's last year as a small hill, so it is known by its own shape. `null` is one with no Report yet. */
export function RepositoryTile({ weeks, size = 28, label, className }: RepositoryTileProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <Hill weeks={weeks} />
    </svg>
  );
}

function Hill({ weeks }: { weeks: readonly number[] | null }) {
  if (weeks === null)
    return (
      <rect
        x=".5"
        y=".5"
        width="27"
        height="27"
        rx="5.5"
        fill="none"
        strokeDasharray="3 3"
        className="stroke-line-strong"
      />
    );
  const year = weeks.slice(-52);
  const live = year.filter((week) => week > 0).length;
  const halves = Array.from(
    { length: 26 },
    (_, i) => ((year[i * 2] ?? 0) + (year[i * 2 + 1] ?? 0)) / 2,
  );
  return (
    <>
      <rect width="28" height="28" rx="6" className="fill-data-amount-2" />
      {live < 4 ? (
        <>
          {live > 0 && (
            <rect x="19" y="12" width="4" height="16" rx="1" className="fill-data-amount-5" />
          )}
          <path d="M5 27.5H23" className="stroke-data-amount-5" />
        </>
      ) : (
        <path
          d={areaUnder(halves, 0, 28, 28, 19 / Math.max(1, ...halves))}
          className="fill-data-amount-5"
        />
      )}
    </>
  );
}
