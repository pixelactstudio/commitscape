import { useId } from "react";
import { ActivityDays, type ActivityDaysProps } from "../drawings/ActivityDays";
import { Week, type WeekTarget } from "../drawings/Week";
import { Choice, cx, PaneHeader, PhoneChoice, Pressable, ringInside } from "../ds";
import { short } from "../format";
import type { KindRow, Kinds, Lead, Show } from "./model";

export type ActivityViewProps = {
  lead: Lead;
  show: Show;
  shows: readonly Show[];
  onShow: (show: Show) => void;
  /** The ISO date of the first day drawn. */
  start: string;
  releases?: ActivityDaysProps["releases"];
  moments?: ActivityDaysProps["moments"];
  onDays: (first: number, last: number) => void;
  week: number[][] | null;
  weekTitle: { title: string; narrowTitle: string } | null;
  onWeek: (target: WeekTarget) => void;
  kinds: Kinds;
  sizes: string | null;
  kindHref: (listKind: number) => string | undefined;
  stale?: boolean;
};

const WORDS: Record<Show, string> = { lines: "Lines", commits: "Commits", people: "People" };

/** The Activity page: every day of the Window, the week's hours and the kinds of work. */
export function ActivityView({
  lead,
  show,
  shows,
  onShow,
  start,
  releases,
  moments,
  onDays,
  week,
  weekTitle,
  onWeek,
  kinds,
  sizes,
  kindHref,
  stale = false,
}: ActivityViewProps) {
  const leadId = useId();
  const weekId = useId();
  const kindsId = useId();
  const options = shows.map((s) => ({ value: s, label: WORDS[s] }));
  const drawing = {
    added: lead.values,
    removed: lead.removed,
    start,
    releases,
    moments,
    note: lead.cutNote,
    noun: lead.noun,
    plural: lead.plural,
    combine: lead.combine,
    onSelect: onDays,
    label: `${lead.title}. Press a day to see its commits.`,
  };
  return (
    <div className={cx("flex flex-col", stale && "opacity-60")} aria-busy={stale || undefined}>
      <section
        aria-labelledby={leadId}
        className="flex flex-col gap-5 border-b border-line-default px-6 pt-7 pb-6 max-sm:gap-3.5 max-sm:px-4 max-sm:pt-4"
      >
        <div className="flex items-end gap-6 max-sm:flex-col max-sm:items-stretch max-sm:gap-3.5">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 id={leadId} className="type-title-28 text-balance text-primary">
              {lead.title}
            </h2>
            <p className="type-body-14 text-secondary max-sm:hidden">{lead.note}</p>
            <p className="type-body-14 text-secondary sm:hidden">{lead.narrowNote}</p>
          </div>
          <Choice
            label="What the days show"
            value={show}
            options={options}
            onChange={onShow}
            className="shrink-0 max-sm:hidden!"
          />
          <PhoneChoice
            label="What the days show"
            value={show}
            options={options}
            onChange={onShow}
            className="sm:hidden!"
          />
        </div>
        <div className="max-sm:hidden">
          <ActivityDays {...drawing} narrow={false} />
        </div>
        <div className="sm:hidden">
          <ActivityDays {...drawing} narrow width={358} />
        </div>
        {lead.removed && (
          <p aria-hidden className="flex gap-4 type-small-13 text-secondary">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-data-amount-5" />
              Added
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-data-rest" />
              Removed
            </span>
          </p>
        )}
      </section>
      <div className="flex min-w-0 flex-col border-line-default max-lg:divide-y max-lg:divide-line-default lg:flex-row lg:divide-x lg:divide-line-default">
        <section
          aria-labelledby={weekId}
          className="flex min-w-0 flex-1 flex-col gap-5 p-6 max-sm:p-4"
        >
          {weekTitle && week ? (
            <>
              <div className="max-sm:hidden">
                <PaneHeader
                  id={weekId}
                  title={weekTitle.title}
                  note="Commits by weekday and hour, on the clock of whoever wrote them. All seven share one scale."
                />
              </div>
              <div className="sm:hidden">
                <PaneHeader
                  title={weekTitle.narrowTitle}
                  note="Commits by hour, on the clock of whoever wrote them. All seven share one scale."
                />
              </div>
              {week.some((d) => d.some(Boolean)) && (
                <>
                  <div className="max-sm:hidden">
                    <Week
                      hours={week}
                      narrow={false}
                      onSelect={onWeek}
                      label="Commits by weekday and hour. Press an hour to see its commits."
                    />
                  </div>
                  <div className="sm:hidden">
                    <Week
                      hours={week}
                      narrow
                      width={358}
                      onSelect={onWeek}
                      label="Commits by weekday and hour. Press an hour to see its commits."
                    />
                  </div>
                </>
              )}
            </>
          ) : (
            <p id={weekId} className="type-body-14 text-secondary">
              The hours of the week could not be read.
            </p>
          )}
        </section>
        <section
          aria-labelledby={kindsId}
          className="flex shrink-0 flex-col gap-4 p-6 max-sm:p-4 lg:w-[29rem]"
        >
          <PaneHeader id={kindsId} title={kinds.title} note={kinds.note} />
          <ul className="flex flex-col max-sm:divide-y max-sm:divide-line-subtle">
            {kinds.rows.map((r) => (
              <li key={r.name}>
                <KindLine
                  row={r}
                  most={kinds.most}
                  href={r.listKind === null ? undefined : kindHref(r.listKind)}
                />
              </li>
            ))}
          </ul>
          {sizes && <p className="type-small-13 text-secondary">{sizes}</p>}
        </section>
      </div>
    </div>
  );
}

function KindLine({ row, most, href }: { row: KindRow; most: number; href: string | undefined }) {
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate type-body-14-medium text-primary">{row.name}</span>
        <span className="type-small-13 whitespace-nowrap text-tertiary">
          {row.share}% of the commits
        </span>
      </span>
      <span
        aria-hidden
        className="flex h-11 w-54 shrink-0 items-end gap-[3px] max-sm:w-28 max-sm:gap-0.5"
      >
        {row.months.map((n, i) => (
          <span
            key={i}
            className="max-w-4 min-w-px flex-1 bg-data-amount-4"
            style={{ height: n ? `${Math.max(2, (n / most) * 44)}px` : 0 }}
          />
        ))}
      </span>
      <span className="w-10 shrink-0 text-right type-body-14 text-primary">
        {short(row.commits)}
      </span>
    </>
  );
  const line = "flex h-17 items-center gap-3 max-sm:h-15";
  return href ? (
    <Pressable
      href={href}
      className={cx(line, "rounded-md no-underline hov:bg-surface-hover", ringInside)}
    >
      {body}
    </Pressable>
  ) : (
    <div className={line}>{body}</div>
  );
}
