import { fixedIn, type Dependencies, type Dependency } from "@commitscape/data";
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy01,
  Package,
  ShieldOff,
  SlashCircle01,
} from "@untitledui/icons";
import { useMemo, useState } from "react";
import { copyText } from "../../clipboard";
import {
  Button,
  Command,
  cx,
  FilterMenu,
  NoMatch,
  PackageRow,
  PhoneRow,
  Pressable,
  ringInside,
  SearchField,
} from "../../ds";
import { useReportClock } from "../../ds/now";
import { Terraces, TerraceSwatch } from "../../drawings";
import { grouped } from "../../format";
import type { Route } from "../../route";
import {
  asTable,
  behindLine,
  behindTitle,
  CROWDED,
  filterDeps,
  filtered,
  fixCommand,
  idOf,
  lead,
  moreWords,
  needOf,
  ranked,
  reasonLine,
  shortWhy,
  registryName,
  registryPage,
  tally,
  terracePackages,
  terraceTitle,
  usedVersion,
  whyLine,
  type DepFilter,
  type Manager,
  type Tally,
} from "./model";

export type DepsViewProps = {
  deps: Dependencies;
  anchor: number;
  filter: DepFilter;
  all: boolean;
  page: number;
  reportHref: (repo: string) => string | undefined;
  href: (target: Partial<Route>) => string | undefined;
  onFilter: (change: Partial<Route>) => void;
  managerFor?: (d: Dependency) => Manager | null;
  onRetry?: () => void;
};

const SHOWN = 9;
const CROWDED_SHOWN = 5;
const PAGE = 200;

/** The Dependencies page: the ones that need somebody, how far behind every package is, and all of them. */
export function DepsView(props: DepsViewProps) {
  const { deps, anchor } = props;
  const [active, setActive] = useState<string | null>(null);
  const counts = useMemo(() => tally(deps.packages), [deps]);
  const crowded = counts.total > CROWDED;
  const only = counts.total === 1 && counts.latest === 1;
  const need = useMemo(
    () => ranked(deps.packages.filter((d) => ["act", "plan"].includes(needOf(d)))),
    [deps],
  );
  const terraces = useMemo(() => terracePackages(deps.packages), [deps]);
  const { now, offset } = useReportClock();
  const { title, note, brief, retry } = lead(deps, anchor, now, offset);
  return (
    <div className="flex min-w-0 flex-col">
      <section
        aria-labelledby="deps-lead"
        className="flex flex-wrap items-end gap-6 px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-5 max-sm:pb-4"
      >
        <div className="flex min-w-60 flex-1 flex-col gap-1">
          <h2 id="deps-lead" className="type-title-28 text-balance text-primary">
            {title}
          </h2>
          {brief ? (
            <>
              <p className="type-body-14 text-secondary max-sm:hidden">{note}</p>
              <p className="type-body-16 text-secondary sm:hidden">{brief}</p>
            </>
          ) : (
            <p className="type-body-14 text-secondary">{note}</p>
          )}
        </div>
        {retry && props.onRetry && <Button onClick={props.onRetry}>Try again</Button>}
        {crowded && <Key counts={counts} />}
      </section>
      {!crowded && need.length > 0 && <Needs need={need.slice(0, 3)} {...props} />}
      {need.length > 0 && (
        <ul className="m-0 hidden list-none flex-col border-t border-line-default p-0 max-sm:flex">
          {need.slice(0, 5).map((d) => (
            <li key={idOf(d)} className="border-b border-line-subtle last:border-b-0">
              <NeedPhoneRow dep={d} reportHref={props.reportHref} />
            </li>
          ))}
        </ul>
      )}
      {terraces.length > 0 && (
        <section
          aria-labelledby="deps-behind"
          className="flex flex-col border-t border-line-default"
        >
          {!crowded && !only ? (
            <div className="flex flex-wrap items-end gap-6 px-6 pt-6 pb-3 max-sm:px-4">
              <div className="flex min-w-60 flex-1 flex-col gap-1">
                <h3
                  id="deps-behind"
                  className="type-heading-16 text-balance text-primary max-sm:type-heading-20"
                >
                  <span className="max-sm:hidden">{terraceTitle(counts)}</span>
                  <span className="sm:hidden">{behindTitle(counts)}</span>
                </h3>
                <p className="type-small-13 text-secondary">
                  A block is a package, a step down is one kind of version further behind.
                  <span className="sm:hidden"> What needs somebody is taller.</span>
                  {counts.unknown > 0 &&
                    ` ${grouped(counts.unknown)} of unknown version ${counts.unknown === 1 ? "is" : "are"} not drawn.`}
                </p>
              </div>
              <Key counts={counts} watch className="max-sm:hidden" />
            </div>
          ) : (
            <h3 id="deps-behind" className="sr-only">
              How far behind
            </h3>
          )}
          <Terraces
            label={terraceTitle(counts)}
            packages={terraces}
            active={active}
            onActive={setActive}
            onSelect={(name) => props.onFilter({ find: name, view: "all" })}
          />
        </section>
      )}
      <List {...props} counts={counts} only={only} active={active} onActive={setActive} />
    </div>
  );
}

function Key({
  counts,
  watch = false,
  className,
}: {
  counts: Tally;
  watch?: boolean;
  className?: string;
}) {
  const parts = [
    { tone: "status-act", words: "Act", n: counts.act, tall: true },
    { tone: "text-primary", words: "Plan", n: counts.plan, tall: true },
    ...(watch ? [{ tone: "status-watch", words: "Watch", n: counts.watch, tall: true }] : []),
    { tone: "data-amount-5", words: "Fine, in production", n: counts.production, tall: false },
    { tone: "data-amount-3", words: "Fine, in development", n: counts.development, tall: false },
  ];
  return (
    <ul className={cx("m-0 flex list-none flex-wrap gap-x-4.5 gap-y-1 p-0", className)}>
      {parts.map((p) => (
        <li key={p.words} className="flex items-center gap-1.75">
          <TerraceSwatch tone={p.tone} tall={p.tall} />
          <span className="type-small-13 text-secondary">{p.words}</span>
          <span className="type-small-13-medium text-primary">{grouped(p.n)}</span>
        </li>
      ))}
    </ul>
  );
}

function markOf(d: Dependency) {
  if (needOf(d) === "plan") return Calendar;
  if (d.vulns.length) return ShieldOff;
  if (d.deprecated || d.archived) return SlashCircle01;
  return AlertTriangle;
}

function packageHref(d: Dependency, reportHref: DepsViewProps["reportHref"]) {
  return (d.repo ? reportHref(d.repo) : undefined) ?? registryPage(d);
}

const runsIn = (d: Dependency) => (d.dev ? "Development" : "Production");

function Needs({
  need,
  reportHref,
  managerFor,
}: DepsViewProps & { need: readonly Dependency[] }) {
  return (
    <div
      className={cx(
        "grid divide-line-default border-t border-line-default max-lg:divide-y max-sm:hidden lg:divide-x",
        need.length === 1 ? "grid-cols-1" : need.length === 2 ? "lg:grid-cols-2" : "lg:grid-cols-3",
      )}
    >
      {need.map((d) => {
        const act = needOf(d) === "act";
        const Mark = markOf(d);
        const command = fixCommand(d, managerFor ? managerFor(d) : "npm");
        const page = packageHref(d, reportHref);
        return (
          <article key={idOf(d)} className="flex min-h-63 min-w-0 flex-col gap-4 p-6">
            <div className="flex flex-col gap-1.5">
              <span className="flex items-center gap-2">
                <Mark
                  size={16}
                  className={act ? "text-status-act" : "text-secondary"}
                  aria-hidden
                />
                <span className={cx("type-small-13-medium", act ? "text-act" : "text-primary")}>
                  {act ? "Act now" : "Plan it"}
                </span>
              </span>
              <h3 className="type-heading-20 break-words text-primary">
                <Pressable
                  href={page}
                  className={cx("rounded-sm no-underline hov:underline", ringInside)}
                >
                  {d.name}
                </Pressable>
              </h3>
              <p className="type-body-14 text-primary">{reasonLine(d)}</p>
              <p className="line-clamp-3 type-body-14 text-secondary" title={whyLine(d)}>
                {whyLine(d)}
              </p>
            </div>
            <div className="mt-auto flex flex-col gap-2.5">
              <p className="type-small-13 text-tertiary">
                {d.git?.added_by ? `${runsIn(d)}, added by ${d.git.added_by}` : runsIn(d)}
              </p>
              {command ? (
                <Command text={command} />
              ) : (
                <Pressable
                  href={page}
                  className={cx(
                    "flex h-10 w-fit items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline",
                    ringInside,
                  )}
                >
                  {`Open on ${registryName(d.ecosystem)}`}
                  <ChevronRight size={16} className="text-tertiary" aria-hidden />
                </Pressable>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function versions(d: Dependency): string {
  const used = usedVersion(d);
  const to = d.vulns.length ? fixedIn(d) : d.latest;
  return to && to !== used ? `${used} to ${to}` : used;
}

function NeedPhoneRow({
  dep,
  reportHref,
}: {
  dep: Dependency;
  reportHref: DepsViewProps["reportHref"];
}) {
  const act = needOf(dep) === "act";
  return (
    <PhoneRow
      title={
        <span className="flex gap-2">
          <span className="min-w-0 flex-1 truncate">{dep.name}</span>
          <span className="shrink-0 type-body-14 text-secondary">{versions(dep)}</span>
        </span>
      }
      reason={<span className={act ? "text-act" : "text-primary"}>{reasonLine(dep)}</span>}
      where={`${shortWhy(dep)} In ${runsIn(dep).toLowerCase()}.`}
      level={act ? "act" : needOf(dep) === "watch" ? "watch" : "normal"}
      icon={needOf(dep) === "watch" ? Package : markOf(dep)}
      href={packageHref(dep, reportHref)}
    />
  );
}

const WHAT = [
  { value: "act", label: "Act" },
  { value: "plan", label: "Plan" },
  { value: "watch", label: "Watch" },
  { value: "fine", label: "Fine" },
];

const RUNS = [
  { value: "runtime", label: "Production" },
  { value: "dev", label: "Development" },
];

const HEAD: readonly [string, string][] = [
  ["What to do", "w-21"],
  ["Package", "min-w-0 flex-1"],
  ["In use", "w-21"],
  ["Latest", "w-21 @max-3xl:hidden"],
  ["Behind", "w-44 @max-2xl:hidden"],
  ["Runs in", "w-24 @max-4xl:hidden"],
  ["Added by", "w-30 @max-5xl:hidden"],
];

function List({
  deps,
  filter,
  all,
  page,
  counts,
  only,
  active,
  onActive,
  onFilter,
  reportHref,
  href,
}: DepsViewProps & {
  counts: Tally;
  only: boolean;
  active: string | null;
  onActive: (name: string | null) => void;
}) {
  const crowded = counts.total > CROWDED;
  const acting = crowded && !filtered(filter) && counts.act > 0;
  const rows = useMemo(
    () => ranked(filterDeps(deps.packages, acting ? { ...filter, prio: "act" } : filter)),
    [deps, filter, acting],
  );
  const limit = all || page > 1 || filtered(filter) ? PAGE * page : crowded ? CROWDED_SHOWN : SHOWN;
  const shown = rows.slice(0, limit);
  const rest = rows.slice(limit);
  const ecosystems = useMemo(
    () =>
      [...new Set(deps.packages.map((d) => d.ecosystem))].map((e) => ({
        value: e,
        label: registryName(e),
      })),
    [deps],
  );
  const title = acting
    ? `${grouped(rows.length)} to act on`
    : filtered(filter)
      ? `${grouped(rows.length)} of ${grouped(counts.total)} packages`
      : `All ${grouped(counts.total)} packages`;
  const clear = () =>
    onFilter({
      prio: undefined,
      eco: undefined,
      use: undefined,
      level: undefined,
      status: undefined,
      find: undefined,
      view: undefined,
      page: undefined,
    });
  const expand = () =>
    onFilter(page > 1 || all || filtered(filter) ? { page: page + 1 } : { view: "all" });
  return (
    <section
      aria-labelledby="deps-all"
      className={cx(
        "flex flex-col border-t border-line-default",
        !all && !filtered(filter) && "max-sm:border-t-0",
      )}
    >
      {only ? (
        <h3 id="deps-all" className="sr-only">
          Your one package
        </h3>
      ) : (
        <div
          className={cx(
            "flex min-h-14 flex-wrap items-center gap-2 px-6 py-2 max-sm:px-4",
            !all && !filtered(filter) && "max-sm:hidden",
          )}
        >
          <h3 id="deps-all" className="min-w-40 flex-1 type-heading-16 text-primary">
            {title}
          </h3>
          <SearchField
            label="Find a package"
            value={filter.find ?? ""}
            onChange={(find) => onFilter({ find: find || undefined, page: undefined })}
            className="w-60 max-sm:w-full"
          />
          {!crowded && (
            <FilterMenu
              name="What to do"
              value={filter.prio ?? null}
              options={WHAT}
              onChange={(v) => onFilter({ prio: v ?? undefined, page: undefined })}
            />
          )}
          <FilterMenu
            name="Runs in"
            value={filter.use ?? null}
            options={RUNS}
            onChange={(v) => onFilter({ use: v ?? undefined, page: undefined })}
          />
          <FilterMenu
            name="From"
            value={filter.eco ?? null}
            options={ecosystems}
            onChange={(v) => onFilter({ eco: v ?? undefined, page: undefined })}
          />
          <Button
            icon={Copy01}
            onClick={() => void copyText(asTable(rows))}
            className="max-sm:hidden"
          >
            Copy as a table
          </Button>
        </div>
      )}
      {rows.length === 0 ? (
        <NoMatch title="No package matches" reason="Nothing is in this group." onClear={clear} />
      ) : (
        <>
          <div className="max-sm:hidden">
            <div className="@container">
              <div
                aria-hidden
                className="flex h-8 items-center gap-4 border-y border-line-default bg-surface-sunken px-6 type-small-13 text-tertiary"
              >
                {HEAD.map(([words, width]) => (
                  <span key={words} className={cx("shrink-0 truncate", width)}>
                    {words}
                  </span>
                ))}
              </div>
            </div>
            <ul className="m-0 flex list-none flex-col p-0">
              {shown.map((d) => (
                <li
                  key={idOf(d)}
                  data-dep={idOf(d)}
                  data-priority={d.priority}
                  onPointerEnter={() => onActive(d.name)}
                  onPointerLeave={() => onActive(null)}
                  onFocus={() => onActive(d.name)}
                  onBlur={() => onActive(null)}
                  className="border-b border-line-subtle"
                >
                  <PackageRow
                    need={needOf(d)}
                    name={d.name}
                    used={usedVersion(d)}
                    latest={d.latest}
                    behind={behindLine(d)}
                    runs={runsIn(d)}
                    addedBy={d.git?.added_by ?? "–"}
                    selected={active === d.name}
                    href={packageHref(d, reportHref)}
                  />
                </li>
              ))}
            </ul>
          </div>
          <ul
            className={cx(
              "m-0 list-none flex-col border-t border-line-default p-0",
              all || only || filtered(filter) ? "hidden max-sm:flex" : "hidden",
            )}
          >
            {shown.map((d) => (
              <li key={idOf(d)} className="border-b border-line-subtle">
                <NeedPhoneRow dep={d} reportHref={reportHref} />
              </li>
            ))}
          </ul>
          {!all && !filtered(filter) && counts.watch > 0 && (
            <Watch
              watching={ranked(deps.packages.filter((d) => needOf(d) === "watch")).slice(
                0,
                WATCH_ON_PHONE,
              )}
              reportHref={reportHref}
            />
          )}
          {rest.length > 0 ? (
            <button
              type="button"
              onClick={expand}
              className={cx(
                "flex h-13 w-full cursor-pointer items-center gap-1 px-6 text-left type-body-14 text-primary hov:bg-surface-hover max-sm:hidden",
                ringInside,
              )}
            >
              {acting ? `Show the other ${grouped(rest.length)}` : moreWords(rest)}
              <ChevronDown size={16} className="text-tertiary" aria-hidden />
            </button>
          ) : all && rows.length > SHOWN ? (
            <button
              type="button"
              onClick={() => onFilter({ view: undefined, page: undefined })}
              className={cx(
                "flex h-13 w-full cursor-pointer items-center gap-1 px-6 text-left type-body-14 text-primary hov:bg-surface-hover max-sm:px-4",
                ringInside,
              )}
            >
              Show fewer
              <ChevronUp size={16} className="text-tertiary" aria-hidden />
            </button>
          ) : null}
          {!all && !filtered(filter) && counts.total > firstOnPhone(counts) && (
            <Pressable
              href={href({ view: "all" })}
              className={cx(
                "flex h-12 items-center gap-1.5 pr-4 pl-13 type-body-14-medium text-primary no-underline sm:hidden",
                ringInside,
              )}
            >
              {`The other ${grouped(counts.total - firstOnPhone(counts))}`}
              <ChevronRight size={18} className="text-tertiary" aria-hidden />
            </Pressable>
          )}
        </>
      )}
    </section>
  );
}

const WATCH_ON_PHONE = 2;

const firstOnPhone = (counts: Tally) =>
  Math.min(5, counts.act + counts.plan) + Math.min(WATCH_ON_PHONE, counts.watch);

function Watch({
  watching,
  reportHref,
}: {
  watching: readonly Dependency[];
  reportHref: DepsViewProps["reportHref"];
}) {
  return (
    <div className="flex flex-col border-t border-line-default sm:hidden">
      <h3 className="px-4 pt-4.5 pb-1 type-heading-16 text-primary">Watch these</h3>
      <ul className="m-0 flex list-none flex-col p-0">
        {watching.map((d) => (
          <li key={idOf(d)} className="border-b border-line-subtle">
            <PhoneRow
              title={
                <span className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate">{d.name}</span>
                  <span className="shrink-0 type-body-14 text-secondary">{versions(d)}</span>
                </span>
              }
              reason={<span className="text-primary">{reasonLine(d)}</span>}
              where={d.dev ? "For development only." : "In production."}
              level="watch"
              icon={Package}
              href={packageHref(d, reportHref)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
