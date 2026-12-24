import type { ReactNode } from "react";
import type { Together, VersusFull, VersusPerson } from "@commitscape/data";
import { Globe01 } from "@untitledui/icons";
import { Avatar, cx, Pressable, ringInside } from "../ds";
import { BackToBack } from "../drawings/BackToBack";
import { hours, num } from "../drawings/format";
import { OneMarkEach } from "../drawings/OneMarkEach";
import { Failed, Waiting } from "../person/parts";
import { article, missingWords } from "../person/profile/model";
import { plural, ready, SECONDS_A_DAY, times, word, type Loaded } from "../person/words";
import {
  busiest,
  nameOf,
  isRead,
  score,
  shortName,
  sideDays,
  spanDays,
  spanWords,
  sumOf,
  viewRows,
  type Side,
  type Span,
  type ViewRow,
} from "./model";

export type VersusViewProps = {
  v: VersusFull;
  /** Which side is the signed-in person, if either. */
  you: Side | null;
  span: Span;
  now: number;
  together: Loaded<Together> | null;
  /** The control that puts somebody else on the other side. */
  picker: ReactNode;
  /** More of either is still being read. */
  reading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  /** Said under the drawing on every width, in place of whose work this is: a Copy names its day. */
  footnote?: string;
};

function SubLine({ person, you }: { person: VersusPerson; you: boolean }) {
  const kind = person.archetypes[0]?.title;
  const who = you ? "You" : `@${person.identity.login}`;
  return (
    <span className="truncate type-body-14 text-secondary">
      {kind ? `${who}, ${article(kind).replace(/^A/, "a")}` : who}
    </span>
  );
}

function Name({ person, you, side }: { person: VersusPerson; you: boolean; side: Side }) {
  const name = nameOf(person);
  return (
    <div className={cx("flex min-w-0 items-center gap-5", side === "a" && "flex-row-reverse")}>
      <Pressable
        href={`/u/${person.identity.login}`}
        aria-label={`${name}’s Profile`}
        className={cx("shrink-0 rounded-full", ringInside)}
      >
        <Avatar
          login={person.identity.login}
          name={name}
          size={72}
          className={
            you ? "ring-2 ring-data-you ring-offset-2 ring-offset-surface-sheet" : undefined
          }
        />
      </Pressable>
      <div className={cx("flex min-w-0 flex-col", side === "a" && "items-end text-right")}>
        <span className="line-clamp-2 max-w-full type-title-28 break-words text-primary">
          {name}
        </span>
        <SubLine person={person} you={you} />
      </div>
    </div>
  );
}

function Total({
  days,
  today,
  you,
  side,
  span,
}: {
  days: readonly number[];
  today: number;
  you: boolean;
  side: Side;
  span: Span;
}) {
  const when = busiest(days, today);
  return (
    <div className={cx("flex flex-col", side === "a" && "items-end text-right")}>
      <span className={cx("type-heading-20 tabular-nums", you ? "text-data-you" : "text-primary")}>
        {times(sumOf(days), "contribution")}
      </span>
      <span className="type-body-14 text-secondary">{when ?? `Nothing ${spanWords[span]}`}</span>
    </div>
  );
}

function PhonePerson({
  person,
  you,
  days,
  side,
}: {
  person: VersusPerson;
  you: boolean;
  days: readonly number[];
  side: Side;
}) {
  const name = nameOf(person);
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col gap-2",
        side === "a" ? "items-end text-right" : "items-start",
      )}
    >
      <Pressable
        href={`/u/${person.identity.login}`}
        aria-label={`${name}’s Profile`}
        className="rounded-full"
      >
        <Avatar login={person.identity.login} name={name} size={56} />
      </Pressable>
      <div className={cx("flex min-w-0 flex-col", side === "a" && "items-end")}>
        <span className="max-w-full truncate type-body-16-medium text-primary">
          {you ? "You" : name}
        </span>
        <span className={cx("type-body-14", you ? "text-data-you" : "text-secondary")}>
          {times(sumOf(days), "contribution")}
        </span>
      </div>
    </div>
  );
}

function Bar({
  value,
  max,
  leads,
  you,
  side,
}: {
  value: number | null;
  max: number;
  leads: boolean;
  you: boolean;
  side: Side;
}) {
  const width = value === null || max <= 0 ? 0 : Math.max(value > 0 ? 1.5 : 0, (value / max) * 100);
  return (
    <span aria-hidden className={cx("flex h-3 min-w-0 flex-1", side === "a" && "justify-end")}>
      {width > 0 && (
        <span
          style={{ width: `${width}%` }}
          className={cx(
            "h-3 rounded-xs border-[1.5px]",
            you ? "border-data-you" : "border-data-amount-5",
            leads && (you ? "bg-data-you" : "bg-data-amount-5"),
          )}
        />
      )}
    </span>
  );
}

function Value({
  row,
  side,
  phone,
  unread,
}: {
  row: ViewRow;
  side: Side;
  phone?: boolean;
  unread: string;
}) {
  const value = row[side];
  const leads = row.winner === side || row.winner === "tie";
  return (
    <span
      className={cx(
        "shrink-0 tabular-nums",
        !phone && "w-27",
        side === "a" && "text-right",
        value === null
          ? "type-small-13 text-tertiary"
          : leads
            ? "type-figure-20 text-primary"
            : phone
              ? "type-body-16 text-secondary"
              : "type-small-13 text-secondary",
      )}
    >
      {value === null ? unread : row.words(value)}
    </span>
  );
}

function ViewByView({
  rows: found,
  you,
  a,
  b,
  settled,
  reading,
}: {
  rows: readonly ViewRow[];
  you: Side | null;
  a: VersusPerson;
  b: VersusPerson;
  settled: boolean;
  reading: boolean;
}) {
  const rows: readonly ViewRow[] = settled ? found : found.map((r) => ({ ...r, winner: null }));
  const unread = reading ? "Reading" : "Not read";
  const said = (r: ViewRow) =>
    `${r.label} ${r.detail}: ${nameOf(a)} ${r.a === null ? unread.toLowerCase() : r.words(r.a)}, ${nameOf(b)} ${r.b === null ? unread.toLowerCase() : r.words(r.b)}.`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 text-center max-sm:text-left">
        <h2 className="type-heading-20 text-balance text-primary">
          {settled
            ? score(rows, a, b, you)
            : reading
              ? "Reading both"
              : "Not everything of both is read"}
        </h2>
        <p className="type-body-14 text-secondary">
          {settled ? (
            <>
              A solid bar leads. There is no total
              <span className="max-sm:hidden">, because these do not add up</span>.
            </>
          ) : (
            "Who leads what is said once both are read."
          )}
        </p>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => {
          const max = Math.max(r.a ?? 0, r.b ?? 0);
          return (
            <li key={r.id} className="border-t border-line-subtle">
              <span className="sr-only">{said(r)}</span>
              <div aria-hidden className="flex h-14.5 items-center gap-4 max-sm:hidden">
                <Value row={r} side="a" unread={unread} />
                <Bar
                  value={r.a}
                  max={max}
                  leads={r.winner !== "b" && r.winner !== null}
                  you={you === "a"}
                  side="a"
                />
                <span className="flex w-49 shrink-0 flex-col items-center text-center">
                  <span className="type-body-14-medium text-primary">{r.label}</span>
                  <span className="type-small-13 text-tertiary">{r.detail}</span>
                </span>
                <Bar
                  value={r.b}
                  max={max}
                  leads={r.winner !== "a" && r.winner !== null}
                  you={you === "b"}
                  side="b"
                />
                <Value row={r} side="b" unread={unread} />
              </div>
              <div aria-hidden className="flex flex-col gap-2 py-3 sm:hidden">
                <div className="flex items-baseline justify-between gap-2">
                  <Value row={r} side="a" phone unread={unread} />
                  <span className="min-w-0 truncate type-body-16 text-primary">{r.label}</span>
                  <Value row={r} side="b" phone unread={unread} />
                </div>
                <div className="flex gap-6">
                  <Bar
                    value={r.a}
                    max={max}
                    leads={r.winner !== "b" && r.winner !== null}
                    you={you === "a"}
                    side="a"
                  />
                  <Bar
                    value={r.b}
                    max={max}
                    leads={r.winner !== "a" && r.winner !== null}
                    you={you === "b"}
                    side="b"
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Shared({
  together,
  you,
  onRetry,
}: {
  together: Loaded<Together>;
  you: Side | null;
  onRetry?: () => void;
}) {
  if (!ready(together))
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-center type-heading-16 text-primary">What you made together</h2>
        {together === "loading" ? (
          <Waiting height={160} label="Reading what they made together" />
        ) : (
          <Failed words="What they made together could not be read." onRetry={onRetry} />
        )}
      </div>
    );
  const repos = together.repositories.slice(0, 8);
  const max = Math.max(1, ...repos.flatMap((r) => [r.a, r.b]));
  const who = you === null ? "They" : "You";
  const count = together.repositories.length;
  const files = together.files && together.files.both > 0 ? together.files : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 text-center">
        <h2 className="type-heading-16 text-primary">
          {count === 0
            ? `${who} share no repository read here`
            : `${who} both work in ${count === 1 ? "one repository" : `${word(count)} repositories`}`}
        </h2>
        {count > 0 && (
          <p className="type-small-13 text-secondary">
            Commits in 12 months, on one scale.
            {files &&
              ` In ${files.name} ${who.toLowerCase()} both changed ${num(files.both)} ${files.both === 1 ? "file" : "files"}.`}
          </p>
        )}
      </div>
      {count > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {repos.map((r) => (
            <li
              key={`${r.owner}/${r.name}`}
              className="flex h-11 items-center gap-4 border-t border-line-subtle first:border-t-0 max-sm:gap-2"
            >
              <span
                className={cx(
                  "w-27 shrink-0 text-right type-body-14 tabular-nums max-sm:w-10",
                  you === "a" ? "text-data-you" : "text-primary",
                )}
              >
                {num(r.a)}
              </span>
              <span aria-hidden className="flex h-2 min-w-0 flex-1 justify-end">
                <span
                  style={{ width: `${(r.a / max) * 100}%` }}
                  className={cx("h-2 rounded-xs", you === "a" ? "bg-data-you" : "bg-data-amount-4")}
                />
              </span>
              <Pressable
                href={`/gh/${r.owner}/${r.name}`}
                title={`${r.owner}/${r.name}`}
                className={cx(
                  "w-49 shrink-0 truncate rounded-sm text-center type-body-14 text-primary no-underline hov:underline max-sm:w-32",
                  ringInside,
                )}
              >
                {`${r.owner}/${r.name}`}
              </Pressable>
              <span aria-hidden className="flex h-2 min-w-0 flex-1">
                <span
                  style={{ width: `${(r.b / max) * 100}%` }}
                  className={cx("h-2 rounded-xs", you === "b" ? "bg-data-you" : "bg-data-amount-4")}
                />
              </span>
              <span
                className={cx(
                  "w-27 shrink-0 type-body-14 tabular-nums max-sm:w-10",
                  you === "b" ? "text-data-you" : "text-primary",
                )}
              >
                {num(r.b)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewHalf({
  reviewer,
  reviewed,
  you,
  side,
  review,
}: {
  reviewer: VersusPerson;
  reviewed: VersusPerson;
  you: Side | null;
  side: Side;
  review: Together["reviews"]["a"];
}) {
  const me = you === side;
  const them = you === (side === "a" ? "b" : "a");
  const name = shortName(reviewer, me);
  const other = them ? "you" : shortName(reviewed, false);
  const answer = me ? "Your" : `${name}’s`;
  return (
    <div
      className={cx(
        "flex min-w-0 flex-1 items-center gap-5 p-6 max-sm:p-4",
        side === "a"
          ? "justify-end text-right max-sm:flex-row-reverse max-sm:text-left"
          : "flex-row-reverse justify-end",
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="type-body-16-medium text-primary">
          {`${name} reviewed ${other} ${times(review.pulls, "time")}`}
        </p>
        <p className="type-small-13 text-secondary">
          {review.median === null
            ? "Nothing to time yet."
            : `${answer} answer came after ${hours(review.median / 3600)}, by the median.`}
        </p>
      </div>
      <OneMarkEach
        count={review.pulls}
        size={76}
        label={`${times(review.pulls, plural(review.pulls, "review"))}`}
        you={me}
      />
    </div>
  );
}

/** Two years back to back, a winner for each view and never one for all, and what the two made together. */
export function VersusView({
  v,
  you,
  span,
  now,
  together,
  picker,
  reading,
  failed,
  onRetry,
  footnote,
}: VersusViewProps) {
  const { a, b } = v.people;
  const today = Math.floor(now / SECONDS_A_DAY);
  const days = { a: sideDays(a, span, today), b: sideDays(b, span, today) };
  const start = new Date((today - spanDays(span) + 1) * SECONDS_A_DAY * 1000)
    .toISOString()
    .slice(0, 10);
  const sides = {
    left: { name: nameOf(a), days: days.a, you: you === "a" },
    right: { name: nameOf(b), days: days.b, you: you === "b" },
  };
  const label = `What ${nameOf(a)} and ${nameOf(b)} did each week`;
  const rows = viewRows(v, span);
  const settled = isRead(v);
  const reviews = together !== null && ready(together) ? together.reviews : null;
  const gaps = [a, b]
    .filter((p) => p.read.missing?.length)
    .map((p) => `${nameOf(p)}:${missingWords(p.read.missing)}`);
  return (
    <div className="flex flex-col divide-y divide-line-default">
      <div className="flex flex-col gap-5 px-6 pt-8 pb-5 max-sm:gap-3 max-sm:px-4 max-sm:pt-4">
        <div className="grid grid-cols-[minmax(0,1fr)_196px_minmax(0,1fr)] items-center max-sm:hidden">
          <Name person={a} you={you === "a"} side="a" />
          <div className="flex justify-center">{picker}</div>
          <Name person={b} you={you === "b"} side="b" />
        </div>
        <div className="grid grid-cols-2 gap-6 sm:hidden">
          <PhonePerson person={a} you={you === "a"} days={days.a} side="a" />
          <PhonePerson person={b} you={you === "b"} days={days.b} side="b" />
          <div className="col-span-2 flex justify-center">{picker}</div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_196px_minmax(0,1fr)] max-sm:hidden">
          <Total days={days.a} today={today} you={you === "a"} side="a" span={span} />
          <span />
          <Total days={days.b} today={today} you={you === "b"} side="b" span={span} />
        </div>
        <div className="max-sm:hidden">
          <BackToBack {...sides} start={start} label={label} height={520} gap={196} width={1150} />
        </div>
        <div className="sm:hidden">
          <BackToBack {...sides} start={start} label={label} height={420} gap={44} width={358} />
        </div>
        <p
          className={cx(
            "flex items-center justify-center gap-2 type-small-13 text-tertiary",
            !footnote && "max-sm:hidden",
          )}
        >
          <Globe01 size={14} className="shrink-0" aria-hidden />
          {footnote ??
            `Public work of both, as anybody else would see it.${span === "all" ? " The drawing is the last 12 months." : ""}`}
        </p>
      </div>
      <div className="p-6 pb-2 max-sm:p-4">
        {reading && !settled && (
          <p role="status" className="pb-3 text-center type-small-13 text-tertiary">
            Reading the rest from GitHub. It fills in by itself.
          </p>
        )}
        {failed && !settled && (
          <div className="pb-4">
            <Failed
              words="GitHub did not answer for all of it, so some views are not known."
              onRetry={onRetry}
            />
          </div>
        )}
        <ViewByView
          rows={rows}
          you={you}
          a={a}
          b={b}
          settled={settled}
          reading={!!reading}
        />
        {gaps.length > 0 && (
          <p className="pt-3 text-center type-small-13 text-tertiary">{gaps.join(" ")}</p>
        )}
      </div>
      {together !== null && (
        <div className="p-6 pb-3 max-sm:p-4">
          <Shared together={together} you={you} onRetry={onRetry} />
        </div>
      )}
      {reviews && reviews.a.pulls + reviews.b.pulls > 0 && (
        <div className="flex flex-col divide-line-default max-sm:divide-y sm:flex-row sm:divide-x">
          <ReviewHalf reviewer={a} reviewed={b} you={you} side="a" review={reviews.a} />
          <ReviewHalf reviewer={b} reviewed={a} you={you} side="b" review={reviews.b} />
        </div>
      )}
    </div>
  );
}
