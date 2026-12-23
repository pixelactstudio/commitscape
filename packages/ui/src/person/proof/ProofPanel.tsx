import { useId, type ReactNode } from "react";
import { Calendar, Lock01, X } from "@untitledui/icons";
import { Checkbox, Choice, cx, IconButton, Option, PhoneChoice, ring } from "../../ds";
import { num } from "../../drawings/format";

export type Period = "month" | "quarter" | "year" | "dates";

const PERIODS: readonly { value: Period; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
  { value: "dates", label: "Dates" },
];

export type ProofPanelRepository = {
  repo: string;
  private: boolean;
  count: number;
  on: boolean;
};

export type ProofPanelProps = {
  period: Period;
  from: string;
  to: string;
  onPeriod: (period: Period) => void;
  onDates: (from: string, to: string) => void;
  /** The organisation or repository the address narrows it to. */
  filter: string | null;
  onFilter: (filter: string | null) => void;
  repositories: readonly ProofPanelRepository[] | null;
  onRepository: (repo: string, on: boolean) => void;
  /** What a link does with private work, when there is some and it is theirs. */
  private: "out" | "count" | null;
  onPrivate: (value: "out" | "count") => void;
  reviews: { on: boolean; count: number | null } | null;
  onReviews: (on: boolean) => void;
  commits: { on: boolean; count: number } | null;
  onCommits: (on: boolean) => void;
};

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-line-default py-5 max-sm:px-4">
      <h3 className="type-body-14-medium text-primary max-sm:type-heading-20">{title}</h3>
      {children}
    </section>
  );
}

function Ticked({
  label,
  checked,
  onChange,
  count,
  lock = false,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  count: number | null;
  lock?: boolean;
}) {
  return (
    <li className="flex min-h-10 items-center gap-2 max-sm:min-h-12">
      <Checkbox
        label={label}
        checked={checked}
        onChange={onChange}
        className="min-w-0 break-all max-sm:[&_label]:type-body-16"
      />
      {lock && <Lock01 size={14} aria-label="Private" className="shrink-0 text-tertiary" />}
      {count !== null && (
        <span className="ml-auto shrink-0 type-small-13 text-tertiary tabular-nums max-sm:type-body-14">
          {num(count)}
        </span>
      )}
    </li>
  );
}

/** What is on a Proof of Work: the period, the repositories, what happens to private work, and what else it shows. */
export function ProofPanel(props: ProofPanelProps) {
  const name = useId();
  const date = (label: string, value: string, change: (v: string) => void) => (
    <label className="flex min-w-0 flex-1 flex-col gap-1 type-small-13 text-secondary max-sm:type-body-14">
      {label}
      <input
        type="date"
        value={value}
        onChange={(e) => /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) && change(e.target.value)}
        className="h-9 w-full min-w-0 rounded-md border border-line-control bg-surface-sunken px-2 type-body-14 text-primary max-sm:h-11 max-sm:type-body-16"
      />
    </label>
  );
  const long = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${iso}T00:00:00Z`));
  return (
    <div className="flex flex-col">
      <Part title="Period">
        <Choice
          label="Period"
          value={props.period}
          options={PERIODS}
          onChange={props.onPeriod}
          className="self-start max-sm:hidden"
        />
        <PhoneChoice
          label="Period"
          value={props.period}
          options={PERIODS}
          onChange={props.onPeriod}
          className="sm:hidden"
        />
        {props.period === "dates" ? (
          <div className="flex gap-2">
            {date("From", props.from, (v) => props.onDates(v, v > props.to ? v : props.to))}
            {date("To", props.to, (v) => props.onDates(v < props.from ? v : props.from, v))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => props.onPeriod("dates")}
            className={cx(
              "flex h-9 cursor-pointer items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-3 text-left type-body-14 text-primary max-sm:h-12 max-sm:type-body-16",
              ring,
            )}
          >
            <Calendar size={16} aria-hidden className="shrink-0 text-tertiary" />
            {`${long(props.from)} to ${long(props.to)}`}
          </button>
        )}
      </Part>
      {props.filter !== null && (
        <Part title="Only in">
          <p className="flex items-center gap-2 type-body-14 break-all text-primary">
            {props.filter}
            <IconButton
              icon={X}
              label={`Show everywhere, not only ${props.filter}`}
              size="xs"
              onClick={() => props.onFilter(null)}
            />
          </p>
        </Part>
      )}
      {props.repositories !== null && props.repositories.length > 0 && (
        <Part title="Repositories">
          <ul className="m-0 flex list-none flex-col p-0">
            {props.repositories.map((r) => (
              <Ticked
                key={r.repo}
                label={r.repo}
                checked={r.on}
                onChange={(on) => props.onRepository(r.repo, on)}
                count={r.count}
                lock={r.private}
              />
            ))}
          </ul>
        </Part>
      )}
      {props.private !== null && (
        <Part title="Private work">
          <div role="radiogroup" aria-label="Private work" className="flex flex-col gap-2">
            <Option
              name={name}
              title="Leave it out"
              reason="Nobody learns that it exists."
              checked={props.private === "out"}
              onChange={() => props.onPrivate("out")}
            />
            <Option
              name={name}
              title="Count it"
              reason="A number, without names and titles."
              checked={props.private === "count"}
              onChange={() => props.onPrivate("count")}
            />
          </div>
        </Part>
      )}
      {(props.reviews !== null || props.commits !== null) && (
        <Part title="Also show">
          <ul className="m-0 flex list-none flex-col p-0">
            {props.reviews !== null && (
              <Ticked
                label="Reviews you gave"
                checked={props.reviews.on}
                onChange={props.onReviews}
                count={props.reviews.count}
              />
            )}
            {props.commits !== null && (
              <Ticked
                label="Commits without a pull request"
                checked={props.commits.on}
                onChange={props.onCommits}
                count={props.commits.count}
              />
            )}
          </ul>
        </Part>
      )}
    </div>
  );
}
