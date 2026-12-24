import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, XClose } from "@untitledui/icons";
import { Tide } from "../drawings/Tide";
import { Avatar } from "../ds/Avatar";
import { Choice } from "../ds/Choice";
import { cx, ringInside, rowRing } from "../ds/cx";
import { useReportClock } from "../ds/now";
import { PaneHeader } from "../ds/PaneHeader";
import { Pressable } from "../ds/Pressable";
import { ReleaseRow } from "../ds/ReleaseRow";
import { Stretch } from "../ds/Stretch";
import { WaitingPane } from "../ds/waiting";
import { date, grouped, many } from "../format";
import { EntityLink, useTo } from "../entityLink";
import * as to from "../to";
import { Majors } from "./Majors";
import {
  majorsTitle,
  overlapNote,
  type Major,
  type ReleaseLine,
  type TideInput,
  type WaitingCommit,
} from "./model";
import { UNRELEASED } from "./picker";

export type ReleasesViewProps = {
  headline: string;
  note: string;
  anchor: number;
  trunk: string;
  copy?: ReactNode;
  tide: TideInput | "missing" | "none" | null;
  title: string;
  lines: readonly ReleaseLine[];
  older: number;
  onOlder?: () => void;
  yours: ReadonlyMap<string, number>;
  pre?: boolean | null;
  onPre?: (pre: boolean) => void;
  families?: readonly { value: string; label: string }[];
  family?: string;
  onFamily?: (family: string) => void;
  major?: number | null;
  onMajor?: (major: number | null) => void;
  waiting: readonly WaitingCommit[] | null;
  waitingCount: number;
  majors: readonly Major[];
};

const WAITING_SHOWN = 4;
const LONG = 8;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const plainDay = (time: number, now: number, offset: number) => {
  const d = new Date((time + offset * 60) * 1000);
  const year =
    d.getUTCFullYear() === new Date((now + offset * 60) * 1000).getUTCFullYear()
      ? ""
      : ` ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`;
};

/** The Releases page: what is out and what waits, the releases, the commits not released yet and every major version. */
export function ReleasesView({
  headline,
  note,
  anchor,
  trunk,
  copy,
  tide,
  title,
  lines,
  older,
  onOlder,
  yours,
  pre = null,
  onPre,
  families,
  family,
  onFamily,
  major = null,
  onMajor,
  waiting,
  waitingCount,
  majors,
}: ReleasesViewProps) {
  const [active, setActive] = useState<string | null>(null);
  const { now, offset } = useReportClock();
  const { go, href } = useTo();
  const open = (tag: string) => {
    if (href(to.release(tag)) !== undefined) go(to.release(tag));
  };
  const drawn = tide !== null && typeof tide === "object" ? tide : null;
  const index =
    drawn === null || active === null
      ? null
      : active === UNRELEASED
        ? drawn.releases.length
        : (() => {
            const at = drawn.releases.findIndex((r) => r.name === active);
            return at < 0 ? null : at;
          })();
  const tagAt = (i: number | null) =>
    drawn === null || i === null ? null : (drawn.releases[i]?.name ?? UNRELEASED);
  const drawing = (height: number, width: number) =>
    drawn && (
      <Tide
        label={`${headline}. Commits not released yet, day by day since ${drawn.start}.`}
        days={drawn.days}
        start={drawn.start}
        releases={drawn.releases}
        height={height}
        width={width}
        active={index}
        onHover={(i) => setActive(tagAt(i))}
        onSelect={(i) => open(tagAt(i) ?? UNRELEASED)}
      />
    );
  const wide = lines.some((l) => l.version.length > LONG);
  return (
    <div className="flex w-full min-w-0 flex-col">
      <section className="flex flex-col gap-5 px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-5">
        <div className="flex items-start gap-6">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="type-title-28 text-balance text-primary">{headline}</h2>
            <p className="type-body-14 text-secondary">{note}</p>
          </div>
          {copy && <div className="max-sm:hidden">{copy}</div>}
        </div>
        {drawn ? (
          <>
            <div className="max-sm:hidden">{drawing(230, 1150)}</div>
            <div className="sm:hidden">{drawing(165, 358)}</div>
          </>
        ) : tide === "missing" ? (
          <p className="type-body-14 text-secondary">
            This Report was written before commitscape counted what waits for a release.
          </p>
        ) : tide === "none" ? (
          <p className="type-body-14 text-secondary">
            No stable release is on {trunk} yet, so there is nothing to draw.
          </p>
        ) : null}
        {copy && <div className="sm:hidden [&_button]:h-11 [&_button]:w-full">{copy}</div>}
      </section>
      <div className="@container">
        <div className="flex flex-col border-t border-line-default @4xl:flex-row">
          <section aria-label={title} className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-6 pt-6 pb-2.5 max-sm:px-4">
              <h3 className="min-w-0 flex-1 type-heading-16 text-primary max-sm:type-heading-20">
                {title}
              </h3>
              {major !== null && (
                <Pressable
                  onClick={() => onMajor?.(null)}
                  className={cx(
                    "flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-secondary bg-surface-selected px-2.5 type-body-14-medium text-primary",
                    ringInside,
                  )}
                  aria-label={`Show every major version, not only v${major}`}
                >
                  v{major}
                  <XClose size={14} className="text-tertiary" aria-hidden />
                </Pressable>
              )}
              {families && families.length > 1 && (
                <select
                  aria-label="Package"
                  value={family ?? ""}
                  onChange={(e) => onFamily?.(e.target.value)}
                  className={cx(
                    "h-7 max-w-48 cursor-pointer rounded-md border border-line-strong bg-surface-sheet px-2 type-body-14 text-primary",
                    ringInside,
                  )}
                >
                  {families.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              )}
              {pre !== null && (
                <Choice
                  bare
                  label="Which releases"
                  value={pre ? "all" : "stable"}
                  options={[
                    { value: "stable", label: "Stable" },
                    { value: "all", label: "With pre-releases" },
                  ]}
                  onChange={(v) => onPre?.(v === "all")}
                />
              )}
            </div>
            <div className="@container max-sm:hidden">
              <div className="flex h-8 items-center gap-4 border-b border-line-default px-6 type-small-13 text-tertiary">
                <span className={cx("shrink-0", wide ? "w-32" : "w-16")}>Version</span>
                <span className="min-w-0 flex-1">In its own words</span>
                <span className="w-21 shrink-0">Released</span>
                <span className="w-16 shrink-0 text-right @max-2xl:hidden">After</span>
                <span className="w-24.5 shrink-0 text-right @max-xl:hidden">Holds</span>
                <span className="w-15 shrink-0 text-right @max-lg:hidden">Yours</span>
              </div>
            </div>
            <ul className="flex flex-col max-sm:hidden">
              {lines.map((l) => (
                <li
                  key={l.tag}
                  onPointerEnter={() => setActive(l.tag)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(l.tag)}
                  onBlur={() => setActive(null)}
                  className="border-b border-line-subtle"
                >
                  <ReleaseRow
                    version={l.version}
                    wide={wide}
                    what={l.pre ? `Pre-release${l.words ? `. ${l.words}` : ""}` : l.words}
                    day={date(l.time, offset)}
                    gap={l.after === null ? null : many(l.after, "day", "days")}
                    commits={l.commits}
                    yours={yours.get(l.tag)}
                    selected={active === l.tag}
                    href={href(to.release(l.tag))}
                  />
                </li>
              ))}
            </ul>
            <ul className="flex flex-col sm:hidden">
              {lines.map((l) => (
                <li
                  key={l.tag}
                  className={cx(
                    "relative flex flex-col border-b border-line-subtle px-4 py-5",
                    rowRing,
                  )}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <Stretch
                      href={href(to.release(l.tag))}
                      className="min-w-0 truncate type-body-16-medium text-primary"
                    >
                      {l.version}
                    </Stretch>
                    <span className="shrink-0 type-body-14 text-secondary">
                      {plainDay(l.time, now, offset)}
                    </span>
                  </div>
                  {l.words && <span className="type-body-16 text-primary">{l.words}</span>}
                  <span className="type-body-14 text-secondary">
                    {many(l.commits, "commit", "commits")}
                    {yours.get(l.tag) ? `, ${grouped(yours.get(l.tag)!)} of them yours` : ""}
                  </span>
                </li>
              ))}
            </ul>
            {older > 0 && (
              <button
                type="button"
                onClick={onOlder}
                className={cx(
                  "flex min-h-13 cursor-pointer items-center gap-1 px-6 type-body-14 text-primary max-sm:px-4 max-sm:type-body-16-medium",
                  ringInside,
                )}
              >
                {many(older, "older release", "older releases")}
                <ChevronDown size={16} className="text-tertiary max-sm:hidden" aria-hidden />
                <ChevronRight size={18} className="text-tertiary sm:hidden" aria-hidden />
              </button>
            )}
          </section>
          <aside className="flex shrink-0 flex-col divide-y divide-line-default border-line-default max-sm:hidden @4xl:w-85 @4xl:border-l @max-4xl:border-t">
            {waitingCount > 0 &&
              (waiting !== null ? (
                <Waiting rows={waiting} count={waitingCount} />
              ) : (
                <section className="flex flex-col gap-3 p-6">
                  <PaneHeader title="Not released yet" />
                  <WaitingPane height={224} rows={3} words="Reading what waits" />
                </section>
              ))}
            {majors.length > 0 && (
              <section className="flex flex-col gap-3 px-6 pt-5.5 pb-6">
                <PaneHeader title={majorsTitle(majors)} />
                <Majors majors={majors} anchor={anchor} picked={major} onPick={onMajor} />
                <p className="type-small-13 text-secondary">{overlapNote(majors)}</p>
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

function Waiting({ rows, count }: { rows: readonly WaitingCommit[]; count: number }) {
  const shown = rows.slice(0, WAITING_SHOWN);
  const more = count - shown.length;
  const { href } = useTo();
  const all = href(to.release(UNRELEASED));
  return (
    <section className="flex flex-col gap-3 p-6">
      <PaneHeader title="Not released yet" />
      <ul className="flex flex-col gap-3">
        {shown.map((c) => (
          <li key={c.sha} className={cx("relative flex items-start gap-3 rounded-sm", rowRing)}>
            <Avatar login={c.login} name={c.author} size={20} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="type-body-14 text-primary">
                <EntityLink to={to.commit(c.sha)}>{c.title}</EntityLink>
              </span>
              <span className="type-small-13 text-tertiary">{c.where}</span>
            </div>
          </li>
        ))}
      </ul>
      {more > 0 && all !== undefined && (
        <Pressable
          href={all}
          className={cx(
            "flex items-center gap-1 self-start rounded-sm type-body-14 text-primary no-underline hov:underline",
            ringInside,
          )}
        >
          {grouped(more)} more
          <ChevronRight size={16} className="text-tertiary" aria-hidden />
        </Pressable>
      )}
    </section>
  );
}
