import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Lock01 } from "@untitledui/icons";
import { Avatar, Button, Choice, cx, SearchField, Stretch, WaitMark } from "../ds";
import { grouped } from "../format";
import {
  countsOf,
  FIRST_ORDER,
  inShow,
  matching,
  onlyBot,
  PAGE,
  since,
  sizeWords,
  sorted,
  startOf,
  stepWords,
  type Order,
  type OrgData,
  type OrgProject,
  type Show,
  type Sort,
  SHOWS,
} from "./model";

const COLUMNS =
  "lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1.5fr)_5rem_5.5rem_6.5rem_5.5rem_4.5rem_7.5rem]";

const HEAD: { by: Sort | null; label: string; right?: boolean; hide?: string }[] = [
  { by: "name", label: "Project" },
  { by: "people", label: "Looked after by" },
  { by: "changes", label: "90 days", right: true },
  { by: null, label: "12 months", hide: "max-lg:hidden" },
  { by: "last", label: "Last change", right: true },
  { by: "size", label: "Size", right: true },
  { by: "pulls", label: "Pulls", right: true },
  { by: null, label: "Report" },
];

function Months({ months, name }: { months: readonly number[] | null; name: string }) {
  if (!months) return <span className="type-small-13 text-tertiary">—</span>;
  const most = Math.max(1, ...months);
  return (
    <svg
      width={59}
      height={20}
      viewBox="0 0 59 20"
      role="img"
      aria-label={`${name}: changes by month, ${months.join(", ")}`}
      className="shrink-0"
    >
      {months.map((n, i) => {
        const h = n > 0 ? Math.max(2, (n / most) * 20) : 1;
        return (
          <rect
            key={i}
            x={i * 5}
            y={20 - h}
            width={4}
            height={h}
            rx={1}
            className={n > 0 ? "fill-data-amount-5" : "fill-data-track"}
          />
        );
      })}
    </svg>
  );
}

function Keepers({ p }: { p: OrgProject }) {
  const keepers = p.keepers;
  if (keepers === null) return <span className="type-small-13 text-tertiary">Not shown</span>;
  if (keepers.length === 0)
    return (
      <span className="inline-flex items-center gap-2 type-body-14 text-primary">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-status-act" />
        {p.bot ? onlyBot(p.bot) : "Nobody"}
      </span>
    );
  const shown = keepers.slice(0, 3);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex shrink-0 items-center">
        {shown.map((k, i) => (
          <Avatar
            key={k.login ?? k.name}
            login={k.login}
            name={k.name}
            size={24}
            className={cx("ring-2 ring-surface-sheet", i > 0 && "-ml-1.5")}
          />
        ))}
      </span>
      <span className="min-w-0 truncate type-body-14 text-primary">
        {keepers[0]!.name}
        {keepers.length > 1 && (
          <span className="text-tertiary"> +{grouped(keepers.length - 1)}</span>
        )}
      </span>
    </span>
  );
}

function Action({
  p,
  configured,
  onRead,
}: {
  p: OrgProject;
  configured: boolean;
  onRead?: (project: OrgProject) => void;
}) {
  if (p.href) return <span className="type-small-13 text-tertiary max-sm:type-body-14">Read</span>;
  if (p.reading)
    return (
      <span className="inline-flex items-center gap-2 type-small-13 text-secondary max-sm:type-body-14">
        <WaitMark waiting label={stepWords(p.step)} />
        {stepWords(p.step)}
      </span>
    );
  if (p.archived) return <span className="type-small-13 text-tertiary">Archived</span>;
  if (p.readable === "app")
    return <span className="sr-only">{configured ? "Needs the App" : "Not readable here"}</span>;
  if (!onRead) return <span className="type-small-13 text-tertiary">Not read</span>;
  return (
    <Button
      variant="tertiary"
      size="xs"
      onClick={() => onRead(p)}
      aria-label={`Read ${p.name}`}
      className="max-sm:h-11"
    >
      Read it
    </Button>
  );
}

function Row({
  p,
  at,
  link,
  configured,
  onRead,
}: {
  p: OrgProject;
  at: number;
  link: string | null;
  configured: boolean;
  onRead?: (project: OrgProject) => void;
}) {
  const note = [p.language, p.says].filter(Boolean).join(" · ");
  return (
    <li
      className={cx(
        "relative grid min-h-14.5 items-center gap-x-4 gap-y-1 border-t border-line-subtle px-6 py-2 max-sm:px-4 max-sm:py-3",
        "max-lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-y-0",
        COLUMNS,
      )}
    >
      <div className="flex min-w-0 flex-col max-lg:col-span-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {p.private && (
            <Lock01 size={14} className="shrink-0 text-tertiary" aria-label="Private" />
          )}
          {link ? (
            <Stretch href={link} className="min-w-0 truncate type-body-14-medium text-primary">
              {p.name}
            </Stretch>
          ) : (
            <span className="min-w-0 truncate type-body-14-medium text-primary">{p.name}</span>
          )}
        </span>
        {note && (
          <span className="truncate type-small-13 text-tertiary max-sm:type-body-14">{note}</span>
        )}
      </div>
      <div className="relative z-10 min-w-0 max-lg:order-3 max-lg:col-span-1">
        <Keepers p={p} />
      </div>
      <span className="text-right type-body-14 text-primary tabular-nums max-lg:hidden">
        {p.commits90 === null ? "—" : grouped(p.commits90)}
      </span>
      <span className="max-lg:hidden">
        <Months months={p.months} name={p.name} />
      </span>
      <span className="text-right type-small-13 whitespace-nowrap text-tertiary max-lg:order-2 max-lg:text-right max-sm:type-body-14">
        {p.lastCommit === null ? "—" : since(at, p.lastCommit)}
      </span>
      <span className="text-right type-small-13 text-tertiary tabular-nums max-lg:hidden">
        {sizeWords(p.sizeKb)}
      </span>
      <span className="text-right type-body-14 text-primary tabular-nums max-lg:hidden">
        {p.open === null ? "—" : grouped(p.open)}
      </span>
      <div className="relative z-10 flex items-center justify-end max-lg:order-4 max-lg:col-span-1">
        <Action p={p} configured={configured} onRead={onRead} />
      </div>
    </li>
  );
}

export type OrgTableProps = {
  data: OrgData;
  linked: boolean;
  show: Show;
  onShow: (show: Show) => void;
  onRead?: (project: OrgProject) => void;
};

/** Every project of the account in one list that can be searched, narrowed and sorted: who looks after it, how often it changes, how big it is, and whether it has a Report. */
export function OrgTable({ data, linked, show, onShow, onRead }: OrgTableProps) {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<Order>(FIRST_ORDER);
  const [limit, setLimit] = useState(PAGE);
  const counts = useMemo(() => countsOf(data.projects), [data.projects]);
  const rows = useMemo(
    () =>
      sorted(
        data.projects.filter((p) => inShow(p, show) && matching(p, query)),
        order,
      ),
    [data.projects, show, query, order],
  );
  const shown = rows.slice(0, limit);
  const choose = (by: Sort) => {
    setOrder((now) => (now.by === by ? { by, down: !now.down } : startOf(by)));
    setLimit(PAGE);
  };
  return (
    <section aria-labelledby="org-table" className="flex min-w-0 flex-col">
      <div className="flex flex-col gap-3 px-6 pt-6 pb-4 max-sm:px-4">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h3 id="org-table" className="type-heading-16 text-primary max-sm:type-heading-20">
              Who looks after what
            </h3>
            <p className="type-small-13 text-secondary max-sm:type-body-14">
              Every project of {data.owner}, from GitHub. A Report adds what GitHub cannot say.
            </p>
          </div>
          <SearchField
            label="Search projects"
            placeholder="Search projects or people"
            value={query}
            onChange={(next) => {
              setQuery(next);
              setLimit(PAGE);
            }}
            className="w-full sm:w-[280px]"
          />
        </div>
        <Choice
          label="Show"
          bare
          value={show}
          onChange={(next) => {
            onShow(next);
            setLimit(PAGE);
          }}
          options={SHOWS.map((s) => ({
            value: s.value,
            label: `${s.label} ${grouped(counts[s.value])}`,
          }))}
        />
      </div>
      <div
        className={cx(
          "grid items-center gap-x-4 border-t border-line-default bg-surface-sunken px-6 py-2 max-lg:hidden",
          COLUMNS,
        )}
      >
        {HEAD.map((h) => {
          const on = h.by !== null && order.by === h.by;
          return (
            <span key={h.label} className={cx(h.right && "text-right")}>
              {h.by === null ? (
                <span className="type-small-13 text-tertiary">{h.label}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => choose(h.by!)}
                  aria-label={`Sort by ${h.label.toLowerCase()}`}
                  className={cx(
                    "inline-flex cursor-pointer items-center gap-1 rounded-sm type-small-13 hov:text-primary",
                    on ? "type-small-13-medium text-primary" : "text-tertiary",
                  )}
                >
                  {h.label}
                  {on &&
                    (order.down ? (
                      <ArrowDown size={12} aria-hidden />
                    ) : (
                      <ArrowUp size={12} aria-hidden />
                    ))}
                </button>
              )}
            </span>
          );
        })}
      </div>
      {shown.length > 0 ? (
        <ul>
          {shown.map((p) => (
            <Row
              key={p.id}
              p={p}
              at={data.at}
              link={linked ? (p.href ?? `/gh/${p.owner}/${p.name}`) : null}
              configured={data.app?.configured !== false}
              onRead={onRead}
            />
          ))}
        </ul>
      ) : (
        <p className="border-t border-line-subtle px-6 py-8 type-body-14 text-secondary max-sm:px-4">
          {query ? "No project or person matches that." : "No project is in this group."}
        </p>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-line-subtle px-6 py-3 max-sm:px-4">
        <p className="type-small-13 text-tertiary max-sm:type-body-14">
          Showing {grouped(shown.length)} of {grouped(rows.length)}
        </p>
        {rows.length > shown.length && (
          <Button
            variant="tertiary"
            trailing={ChevronRight}
            onClick={() => setLimit(limit + PAGE)}
            className="max-sm:h-11"
          >
            Show {grouped(Math.min(PAGE, rows.length - shown.length))} more
          </Button>
        )}
      </div>
    </section>
  );
}
