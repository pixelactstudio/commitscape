import { mound } from "./land-curves";
import { token } from "./drawing";

export type RepoPictureProps = {
  weeks: readonly number[] | null;
  size?: number;
  label?: string;
};

const HALVES = 26;

/**
 * A repository known by its own shape: 12 months of weekly commits as a small hill. A post where
 * too few weeks have commits, a dashed outline where nothing was read yet.
 */
export function RepoPicture({ weeks, size = 28, label }: RepoPictureProps) {
  const frame = {
    viewBox: "0 0 28 28",
    width: size,
    height: size,
    role: label ? ("img" as const) : undefined,
    "aria-label": label,
    "aria-hidden": label ? undefined : true,
  };
  if (!weeks) {
    return (
      <svg {...frame}>
        <rect
          x="0.5"
          y="0.5"
          width="27"
          height="27"
          rx="5.5"
          fill="none"
          stroke={token("line-strong")}
          strokeDasharray="3 3"
        />
      </svg>
    );
  }
  const year = weeks.slice(-52);
  const halves = Array.from(
    { length: HALVES },
    (_, i) => ((year[i * 2] ?? 0) + (year[i * 2 + 1] ?? 0)) / 2,
  );
  const top = Math.max(1, ...halves);
  const busy = year.filter((v) => v > 0).length;
  return (
    <svg {...frame}>
      <rect width="28" height="28" rx="6" fill={token("data-amount-2")} />
      {busy < 4 ? (
        <>
          <rect x="19" y="12" width="4" height="16" rx="1" fill={token("data-amount-5")} />
          <path d="M5 27.5H23" stroke={token("data-amount-5")} />
        </>
      ) : (
        <path d={mound(halves, 0, 28, 28, 19 / top)} fill={token("data-amount-5")} />
      )}
    </svg>
  );
}
