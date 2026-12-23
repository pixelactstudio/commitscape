import { Avatar, cx, PaneHeader } from "../ds";
import { languageTone } from "../drawings";
import { MONTHS } from "../drawings/format";
import { grouped, share } from "../format";
import {
  activity,
  activityTitle,
  languagesOf,
  languagesTitle,
  lookers,
  lookersTitle,
  type OrgData,
} from "./model";

const PEOPLE_SHOWN = 8;

const pane = "flex min-w-0 flex-col gap-4 p-6 max-sm:p-4";

/** The people of the account by how many projects each looks after. */
export function LookersPane({ data }: { data: OrgData }) {
  const rows = lookers(data.projects);
  const shown = rows.slice(0, PEOPLE_SHOWN);
  const most = rows[0]?.projects ?? 1;
  return (
    <section aria-labelledby="org-people" className={pane}>
      <PaneHeader
        id="org-people"
        as="h3"
        title={lookersTitle(rows)}
        note="People by the projects they changed at least three times in 90 days."
      />
      {shown.length > 0 ? (
        <ul className="flex flex-col">
          {shown.map((r) => (
            <li
              key={r.key}
              className="flex h-11 items-center gap-3 border-t border-line-subtle first:border-t-0"
            >
              <Avatar login={r.login} name={r.name} size={24} />
              <span className="min-w-0 flex-1 truncate type-body-14 text-primary">{r.name}</span>
              <span aria-hidden className="h-1.5 w-20 shrink-0 rounded-xs bg-data-track max-sm:hidden">
                <span
                  className="block h-full rounded-xs bg-data-amount-5"
                  style={{ width: `${Math.max(6, (r.projects / most) * 100)}%` }}
                />
              </span>
              <span className="w-9 shrink-0 text-right type-body-14-medium text-primary tabular-nums">
                {grouped(r.projects)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-body-14 text-secondary">No project has had three changes from one person in 90 days.</p>
      )}
      {rows.length > shown.length && (
        <p className="type-small-13 text-tertiary max-sm:type-body-14">
          and {grouped(rows.length - shown.length)} more {rows.length - shown.length === 1 ? "person" : "people"} who look after one or two.
        </p>
      )}
    </section>
  );
}

/** The changes of every project, month by month, over twelve months. */
export function ActivityPane({ data }: { data: OrgData }) {
  const a = activity(data.projects, data.at);
  const most = Math.max(1, ...a.totals);
  const label = a.totals
    .map((n, i) => `${MONTHS[new Date((a.starts[i] ?? 0) * 1000).getUTCMonth()]} ${n}`)
    .join(", ");
  return (
    <section aria-labelledby="org-activity" className={pane}>
      <PaneHeader
        id="org-activity"
        as="h3"
        title={activityTitle(a)}
        note={`Changes on the default branch of ${grouped(a.counted)} ${a.counted === 1 ? "project" : "projects"}, by calendar month.`}
      />
      <div role="img" aria-label={label} className="flex h-40 items-end gap-1.5">
        {a.totals.map((n, i) => {
          const month = MONTHS[new Date((a.starts[i] ?? 0) * 1000).getUTCMonth()] ?? "";
          return (
            <span key={a.starts[i]} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1.5">
              <span
                aria-hidden
                className={cx("w-full rounded-t-xs", n > 0 ? "bg-data-amount-5" : "bg-data-track")}
                style={{ height: n > 0 ? `${Math.max(3, (n / most) * 100)}%` : 2 }}
              />
              <span aria-hidden className="text-center type-label-12 text-tertiary max-sm:type-label-14">
                {month.slice(0, 1)}
              </span>
            </span>
          );
        })}
      </div>
      <p className="type-small-13 text-tertiary max-sm:type-body-14">
        {a.total > 0
          ? `The busiest month had ${grouped(most)}. A month still running counts what is in so far.`
          : "No project had a change in these months."}
      </p>
    </section>
  );
}

/** What the code of the account is written in, by how much of it. */
export function LanguagesPane({ data }: { data: OrgData }) {
  const rows = languagesOf(data.projects);
  const total = rows.reduce((n, r) => n + r.bytes, 0);
  return (
    <section aria-labelledby="org-languages" className={pane}>
      <PaneHeader
        id="org-languages"
        as="h3"
        title={languagesTitle(rows)}
        note="By the size of the files, as GitHub counts them, across every project that is not archived."
      />
      {rows.length > 0 ? (
        <>
          <div aria-hidden className="flex h-3 w-full gap-0.5 overflow-hidden rounded-xs">
            {rows.map((r) => (
              <span
                key={r.name}
                className="block h-full min-w-0.5"
                style={{
                  flex: `${r.bytes} 1 0`,
                  background: `var(--${r.name === "Others" ? "data-rest" : languageTone(r.name)})`,
                }}
              />
            ))}
          </div>
          <ul className="flex flex-col">
            {rows.map((r) => (
              <li
                key={r.name}
                className="flex h-9 items-center gap-3 border-t border-line-subtle first:border-t-0"
              >
                <span
                  aria-hidden
                  className="size-3 shrink-0 rounded-[2px]"
                  style={{
                    background: `var(--${r.name === "Others" ? "data-rest" : languageTone(r.name)})`,
                  }}
                />
                <span className="min-w-0 flex-1 truncate type-body-14 text-primary">{r.name}</span>
                <span className="shrink-0 type-small-13 text-tertiary max-sm:type-body-14">
                  {grouped(r.projects)} {r.projects === 1 ? "project" : "projects"}
                </span>
                <span className="w-10 shrink-0 text-right type-body-14-medium text-primary tabular-nums">
                  {share(r.bytes, total)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="type-body-14 text-secondary">GitHub names no language for these projects.</p>
      )}
    </section>
  );
}
