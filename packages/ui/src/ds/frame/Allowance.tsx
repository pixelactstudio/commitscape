import { cx } from "../cx";

export type AllowanceProps = {
  remaining?: number | undefined;
  limit?: number | undefined;
  resets?: string | undefined;
  lost?: boolean;
};

/** The viewer's GitHub allowance this hour, and when it resets. */
export function Allowance({ remaining, limit, resets, lost = false }: AllowanceProps) {
  const known = !lost && limit !== undefined && limit > 0 && remaining !== undefined;
  const low = known && remaining / limit < 0.1;
  return (
    <div className="flex flex-col gap-1 px-2">
      <div className="flex items-center justify-between gap-2 type-small-13">
        <span className="text-secondary">GitHub allowance</span>
        {lost ? (
          <span className="text-tertiary">Needs sign-in</span>
        ) : (
          low && (
            <span className="type-small-13-medium text-watch">
              {remaining === 0 ? "Used up" : "Low"}
            </span>
          )
        )}
      </div>
      <span
        role="meter"
        aria-label="GitHub allowance left"
        aria-valuemin={0}
        aria-valuemax={known ? limit : 1}
        aria-valuenow={known ? remaining : 0}
        className="block h-1 overflow-hidden rounded-full bg-data-track"
      >
        <span
          className={cx("block h-full", low ? "bg-status-watch" : "bg-data-amount-4")}
          style={{ width: known ? `${(remaining / limit) * 100}%` : "0%" }}
        />
      </span>
      <span className="flex items-center justify-between gap-2 type-small-13 text-tertiary">
        {known ? (
          <>
            <span>
              {remaining.toLocaleString("en-US")} of {limit.toLocaleString("en-US")} left
            </span>
            {resets && <span>resets {resets}</span>}
          </>
        ) : (
          <span>{lost ? "Sign in again to read it." : "Reading it from GitHub…"}</span>
        )}
      </span>
    </div>
  );
}
