import { useMemo, useState } from "react";
import { Spinner } from "@astryxdesign/core/Spinner";
import {
  placesOf,
  STATUS_WORDS,
  VIEWS,
  type Place,
  type StandingRow,
  type Standings,
  type View,
} from "@commitscape/data";
import { compact, date, grouped, many } from "../format";
import { A } from "../kit/A";
import { Avatar, Badge, cx } from "../sheet/atoms";
import { MoreLink, Segmented } from "../sheet/controls";
import { Cell, RuleH, SecHead, Th } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { useCounting } from "../data";
import { Counting } from "../kit/pending";

const SHOWN = 10;

const SHORT: Record<View, string> = {
  surviving: "Still running",
  prsMerged: "PRs merged",
  reviews: "Reviews",
  linesAdded: "Lines added",
  commits: "Commits",
};

function valueOf(r: StandingRow, view: View): number | null {
  return view === "surviving" ? r.surviving : r[view];
}

function placesByView(standings: Standings): Record<View, Map<string, Place>> {
  const given = standings.places;
  if (!given)
    return Object.fromEntries(VIEWS.map((v) => [v.id, placesOf(standings.people, v.id)])) as Record<
      View,
      Map<string, Place>
    >;
  const out = Object.fromEntries(VIEWS.map((v) => [v.id, new Map<string, Place>()])) as Record<
    View,
    Map<string, Place>
  >;
  for (const [key, list] of Object.entries(given)) for (const p of list) out[p.view].set(key, p);
  return out;
}

/** The views this repository has numbers for. */
export function viewsOf(standings: Standings) {
  return VIEWS.filter((v) =>
    standings.people.some((r) =>
      v.id === "surviving" ? r.survivingStatus !== null : r[v.id] !== null,
    ),
  );
}

function Pending({ status }: { status: StandingRow["survivingStatus"] }) {
  if (status === "counting" || status === "stale")
    return (
      <span className="inline-flex items-center gap-1.5 text-secondary">
        <Spinner size="sm" /> counting
      </span>
    );
  return <span className="text-secondary">not counted</span>;
}

const shown = (view: View, value: number) =>
  view === "linesAdded" || view === "surviving" || value >= 100_000
    ? compact(value)
    : grouped(value);

function Value({
  r,
  value,
  view,
  big = false,
}: {
  r: StandingRow;
  value: number | null;
  view: View;
  big?: boolean;
}) {
  const counting = useCounting();
  if (value !== null)
    return (
      <span className={big ? "type-stat-sm" : "text-sm font-semibold"}>{shown(view, value)}</span>
    );
  if (counting && (view === "surviving" || view === "linesAdded"))
    return <Counting width={big ? 64 : 40} height={big ? 20 : 12} />;
  if (view === "surviving") return <Pending status={r.survivingStatus} />;
  const status = r.statuses?.[view];
  return <span className="text-tertiary">{status ? STATUS_WORDS[status] : "—"}</span>;
}

/** Everyone's place in a repository for the view chosen, as a ruled table: the place, the person, a meter against the first and their number; the focused person tinted and kept in sight; never one score. */
export function Leaderboard({
  standings,
  focus,
  view,
  onView,
  link = true,
  onAll,
  loadingAll = false,
}: {
  standings: Standings;
  focus?: string | null;
  view: View;
  onView: (v: View) => void;
  link?: boolean;
  onAll?: (all: boolean) => void;
  loadingAll?: boolean;
}) {
  const [all, setAll] = useState(false);
  const everyone = standings.total ?? standings.people.length;
  const partial = everyone > standings.people.length;
  const counting = useCounting();
  const places = useMemo(() => placesByView(standings), [standings]);
  const known = viewsOf(standings);
  const views = counting
    ? VIEWS.filter(
        (v) => v.id === "surviving" || v.id === "linesAdded" || known.some((k) => k.id === v.id),
      )
    : known;
  const by = views.some((v) => v.id === view) ? view : (views[0]?.id ?? "commits");
  const sorted = useMemo(
    () =>
      [...standings.people].sort(
        (a, b) =>
          (places[by].get(a.key)?.place ?? Infinity) - (places[by].get(b.key)?.place ?? Infinity) ||
          (b.commits ?? 0) - (a.commits ?? 0),
      ),
    [standings, places, by],
  );
  const focused = focus?.toLowerCase();
  const isYou = (r: StandingRow) => (!!focused && r.login?.toLowerCase() === focused) || r.you;
  const rows = all && !partial ? sorted : sorted.slice(0, SHOWN);
  const most = Math.max(1, ...sorted.map((r) => valueOf(r, by) ?? 0));
  const you = sorted.findIndex(isYou);
  const pinned = (!all || partial) && you >= SHOWN ? sorted[you] : null;
  const { owner, name } = standings.repo;
  const meta = VIEWS.find((v) => v.id === by);
  const twins = useMemo(() => {
    const seen = new Map<string, number>();
    for (const r of standings.people) seen.set(r.name, (seen.get(r.name) ?? 0) + 1);
    return new Set([...seen].filter(([, n]) => n > 1).map(([n]) => n));
  }, [standings]);
  const entry = (r: StandingRow) => (
    <Entry
      key={r.key}
      r={r}
      place={places[by].get(r.key)}
      value={valueOf(r, by)}
      top={most}
      view={by}
      you={isYou(r)}
      owner={owner}
      name={name}
      link={link}
      alias={twins.has(r.name)}
    />
  );
  return (
    <div className="flex w-full flex-col gap-5">
      <SecHead
        title="Standings"
        sub={`${many(everyone, "person", "people")}, ranked by ${meta?.label.toLowerCase() ?? "commits"} over the whole history. ${meta?.why ?? ""}${standings.hidden > 0 ? ` ${many(standings.hidden, "person has", "people have")} chosen to stay out.` : ""}`}
        right={
          views.length > 1 ? (
            <Segmented
              label="Rank by"
              value={by}
              onChange={(v) => onView(v)}
              options={views.map((v) => ({ value: v.id, label: SHORT[v.id] }))}
            />
          ) : undefined
        }
      />
      <div className="flex flex-col">
        <Th>
          <Cell w={32} num>
            Place
          </Cell>
          <Cell grow>Person</Cell>
          <Cell w={220} className="max-sm:hidden" />
          <Cell w={72} num>
            {SHORT[by]}
          </Cell>
        </Th>
        <RuleH />
        <ol className="m-0 flex list-none flex-col p-0 [&>*+*]:border-t [&>*+*]:border-rule">
          {rows.map(entry)}
          {pinned && entry(pinned)}
        </ol>
        <RuleH />
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 px-2">
          <span className="t-small text-ink-3">
            {standings.repo.pullsReadAt
              ? `Read ${date(standings.repo.builtAt)}; pull requests and reviews from GitHub.`
              : "GitHub's pull requests for this repository are still being read."}
          </span>
          {everyone > SHOWN && (
            <MoreLink
              onClick={() => {
                setAll(!all);
                onAll?.(!all);
              }}
            >
              {loadingAll
                ? "Loading…"
                : all && !partial
                  ? "Show fewer"
                  : `Show all ${grouped(everyone)}`}
            </MoreLink>
          )}
        </div>
      </div>
    </div>
  );
}

function Entry({
  r,
  place,
  value,
  top,
  view,
  you,
  owner,
  name,
  link,
  alias,
}: {
  r: StandingRow;
  place: Place | undefined;
  value: number | null;
  top: number;
  view: View;
  you: boolean;
  owner: string;
  name: string;
  link: boolean;
  alias: boolean;
}) {
  const body = (
    <>
      <span className="w-8 shrink-0 text-end t-body font-medium text-ink-2 tabular-nums">
        {place?.place ?? "–"}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <Avatar login={r.login} name={r.name} size={24} />
        <span className="truncate t-body-m text-ink">{r.name}</span>
        {alias && r.login && <span className="truncate t-small text-ink-3">@{r.login}</span>}
        {you && <Badge tone="brand">You</Badge>}
      </span>
      <span className="w-[220px] shrink-0 max-sm:hidden">
        <Meter value={value ?? 0} max={top} tone="brand" />
      </span>
      <span className="w-[72px] shrink-0 text-end t-body font-medium text-ink tabular-nums">
        <Value r={r} value={value} view={view} />
      </span>
    </>
  );
  const cls = cx("flex min-h-11 w-full items-center gap-4 px-2", you && "bg-brand-50");
  return (
    <li aria-current={you || undefined}>
      {link && r.login ? (
        <A
          href={`/u/${r.login}/${owner}/${name}`}
          className={cx(cls, "row-hover rounded-md text-inherit no-underline")}
        >
          {body}
        </A>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
