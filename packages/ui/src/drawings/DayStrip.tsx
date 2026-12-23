import { count } from "./format";
import { f1, paint } from "./math";

/** One day on a line of 24 hours, a mark for each commit at its time. */
export function DayStrip({ hours }: { hours: readonly number[] }) {
  const words = `${count(hours.length, "commit")} through the day`;
  return (
    <svg width={121} height={18} viewBox="0 0 121 18" role="img" aria-label={words}>
      <path d="M0 13.5H120" stroke={paint("line-strong")} />
      {[0, 6, 12, 18, 24].map((h) => (
        <path key={h} d={`M${h * 5} 13v3`} stroke={paint("line-strong")} />
      ))}
      {hours.map((h, i) => (
        <path
          key={i}
          d={`M${f1(h * 5)} 4V13`}
          stroke={paint("data-amount-4")}
          strokeWidth={1.5}
        />
      ))}
    </svg>
  );
}
