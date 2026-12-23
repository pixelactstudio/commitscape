import type {
  CoupledFile,
  CoupledGroup,
  CoupledRow,
  Fall,
  Falls,
  Hotspot,
  Land,
} from "@commitscape/data";
import { ChevronRight } from "@untitledui/icons";
import { useMemo, type ReactNode } from "react";
import {
  Avatar,
  Choice,
  cx,
  Notice,
  NotReadYet,
  PaneHeader,
  Path,
  Person,
  PersonChip,
  Presence,
  Pressable,
  ringInside,
  rowRing,
  Stretch,
} from "../../ds";
import { Hotspots, PartedBar, TakenAway, type HotFile } from "../../drawings";
import { short } from "../../drawings/format";
import { grouped, many, share } from "../../format";
import type { Route } from "../../route";
import { useMedia } from "../../terrain/hooks";
import * as to from "../../to";
import { inWords, capital, firstName } from "../say";
import {
  change,
  choices,
  headline,
  hotRows,
  isViewer,
  landOf,
  pairRows,
  pairScale,
  takes,
  whoNext,
  type HotRow,
  type PairRow,
} from "./model";

export type Part<T> = { data: T | null; missing: boolean; error: string | null };

export type PairTab = "pairs" | "same" | "groups" | "files";

export type RiskViewProps = {
  falls: Part<Falls>;
  land: Part<Land>;
  chosen: Fall | null;
  choosing?: boolean;
  hotspots: readonly Hotspot[];
  hotspotCount: number;
  pairs: readonly CoupledRow[];
  pairCount: number;
  same: readonly CoupledRow[];
  sameCount: number;
  groups: readonly CoupledGroup[];
  files: readonly CoupledFile[];
  rank: "lines" | "complexity";
  tab: PairTab | null;
  file: string | null;
  all: boolean;
  viewer: string | null;
  logins: ReadonlyMap<number, string>;
  href: (target: Partial<Route>) => string | undefined;
  onOpen?: (target: Partial<Route>) => void;
  onChoose: (id: number | null) => void;
  onTab?: (tab: PairTab) => void;
  onRetry?: () => void;
};

const SHOWN = 8;
const PHONE_SHOWN = 5;
const PAIRS_SHOWN = 6;

const WRITTEN_BEFORE = "This Report was written before commitscape counted this.";

/** The Risk page: the land with somebody taken away, the Hotspots, and what changes together. */
export function RiskView(props: RiskViewProps) {
  return (
    <div className="flex min-w-0 flex-col">
      <Lead {...props} />
      <HotspotPanes {...props} />
      <Pairs {...props} />
    </div>
  );
}

function Lead({
  falls,
  land,
  chosen,
  choosing,
  viewer,
  logins,
  onOpen,
  onChoose,
  onRetry,
}: RiskViewProps) {
  const data = falls.data;
  const you = chosen !== null && isViewer(chosen.person, viewer, logins);
  const drawn = useMemo(
    () => (land.data ? landOf(land.data, data, chosen) : null),
    [land.data, data, chosen],
  );
  const lostNext = useMemo(
    () => new Map(chosen?.lost.map((f) => [f.path, f.next?.person.name]) ?? []),
    [chosen],
  );
  const failed = falls.error ?? land.error;
  const phone = useMedia("(max-width: 639px)");
  const title = data
    ? headline(data, chosen, you)
    : falls.missing
      ? "Where would it hurt"
      : "What falls could not be read";
  const then = data && change(data, chosen);
  const next = data && whoNext(data, chosen, you);
  const goes = data ? takes(data, chosen) : false;
  return (
    <section
      aria-labelledby="risk-lead"
      className="flex flex-col gap-5.5 border-b border-line-default px-6 pt-7 pb-6 max-sm:gap-4 max-sm:px-0 max-sm:pt-5"
    >
      <div className="flex flex-col gap-4 max-sm:px-4">
        <div className="flex flex-col gap-1">
          <h2 id="risk-lead" className="type-title-28 text-primary">
            {title}
          </h2>
          <p className="type-body-14 text-secondary max-sm:type-body-16">
            {falls.missing ? (
              WRITTEN_BEFORE
            ) : (
              <>
                {then && <span>{then} </span>}
                <span className="max-sm:hidden">
                  {data &&
                    (data.lines > 0
                      ? `A column is a file and stands as long as its main owner is Active. What lies flat has nobody.${next ? ` ${next}` : ""}`
                      : "Nobody has to be taken away from code that is not there.")}
                </span>
              </>
            )}
          </p>
        </div>
        {data && data.people.length > 0 && (
          <div
            role="group"
            aria-label="Take away"
            className="flex flex-wrap items-center gap-2 max-sm:-mr-4 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:p-0.5 max-sm:pr-4"
          >
            <span className="type-body-14 text-secondary max-sm:sr-only">Take away</span>
            <PersonChip
              name="Nobody"
              face={false}
              current={chosen === null && !choosing}
              onClick={() => onChoose(null)}
              className="max-sm:h-11"
            />
            {choices(data.people, chosen, viewer, logins).map((p) => {
              const mine = isViewer(p.person, viewer, logins);
              return (
                <PersonChip
                  key={p.person.id}
                  name={mine ? "You" : p.person.name}
                  short={mine ? "You" : firstName(p.person.name)}
                  login={p.person.login ?? logins.get(p.person.id) ?? null}
                  current={chosen?.person.id === p.person.id}
                  onClick={() => onChoose(p.person.id)}
                  className="max-sm:h-11"
                />
              );
            })}
          </div>
        )}
      </div>
      {failed && (
        <Notice
          kind="failed"
          action={onRetry ? { label: "Try again", onClick: onRetry } : undefined}
        >
          {falls.error ? "What falls could not be read." : "The land could not be read."} {failed}
        </Notice>
      )}
      {data && data.lines > 0 && (
        <div className="max-sm:hidden">
          <PartedBar
            label="How much of the code"
            parts={[
              {
                value: data.lines - data.nobody - (goes ? chosen!.lines : 0),
                figure: `${short(data.lines - data.nobody - (goes ? chosen!.lines : 0))} lines`,
                words: goes ? "keep somebody Active" : "have an Active owner",
                tone: "data-amount-4",
              },
              ...(goes
                ? [
                    {
                      value: chosen!.lines,
                      figure: `${short(chosen!.lines)} lines`,
                      words: "would lose their Active owner",
                      tone: "status-act",
                      ink: "text-act",
                      flat: true,
                    },
                  ]
                : []),
              {
                value: data.nobody,
                figure: `${short(data.nobody)} lines`,
                words: "have nobody Active already",
                tone: "data-ground",
                flat: true,
              },
            ]}
          />
        </div>
      )}
      {drawn && drawn.files.length > 0 ? (
        <TakenAway
          label={title}
          files={drawn.files}
          standing={(i) => drawn.standing[i]!}
          height={phone ? 480 : 500}
          top={36}
          bottom={24}
          layout={{ turn: 0.6 }}
          named={phone ? Infinity : Math.max(100, Math.round((data?.lines ?? 0) / 60))}
          note={(column) => {
            const lost =
              column.length === 1 ? lostNext.get(drawn.files[column[0]!]!.id) : undefined;
            return lost ? `${firstName(lost)} knows it next` : undefined;
          }}
          onSelect={(column) => {
            const first = drawn.files[column[0]!]!;
            if (!onOpen) return;
            if (column.length === 1 && !first.rest) onOpen(to.file(first.id));
            else if (first.folder !== "other") onOpen(to.folder(first.folder));
          }}
        />
      ) : (
        !failed && (
          <div className="max-sm:px-4">
            <NotReadYet shape="land" className="h-60" />
            <p className="type-small-13 text-tertiary">
              {land.missing
                ? WRITTEN_BEFORE
                : "No file in this repository was written by a person."}
            </p>
          </div>
        )
      )}
      {data && data.lines > 0 && (
        <ul className="m-0 hidden list-none flex-wrap gap-2 px-4 pb-1 max-sm:flex">
          {(
            [
              ["data-amount-4", goes ? "Stands: somebody Active" : "Has an Active owner"],
              ...(goes
                ? [["status-act", `Falls with ${you ? "you" : firstName(chosen!.person.name)}`]]
                : []),
              ["data-ground", "Has nobody already"],
            ] as [string, string][]
          ).map(([tone, words]) => (
            <li key={words} className="flex items-center gap-2 pr-2">
              <span
                aria-hidden
                className="size-3 shrink-0 rounded-[2px]"
                style={{ background: `var(--${tone})` }}
              />
              <span className="type-small-13 text-secondary">{words}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function hotTitle(n: number): string {
  if (n === 0) return "No file is both long and often changed";
  if (n === 1) return "One file is long and keeps changing";
  return `${grouped(n)} files are long and keep changing`;
}

function HotspotPanes(props: RiskViewProps) {
  const { hotspots, hotspotCount, rank, all, viewer, logins, href, onOpen } = props;
  const rows = useMemo(() => hotRows(hotspots, rank), [hotspots, rank]);
  const mine = (r: HotRow) => r.owner !== null && isViewer(r.owner, viewer, logins);
  const dots = useMemo<HotFile[]>(() => {
    const busiest = new Set(
      [...rows]
        .sort((a, b) => b.commits - a.commits)
        .slice(0, 4)
        .map((r) => r.path),
    );
    return rows.map((r) => ({
      id: r.path,
      name: r.name,
      commits: r.commits,
      lines: r.lines,
      state: r.state,
      you: r.owner !== null && isViewer(r.owner, viewer, logins),
      big: busiest.has(r.path),
    }));
  }, [rows, viewer, logins]);
  const unowned = rows.filter((r) => r.state !== "Active").length;
  const cut = rows.length < hotspotCount;
  const every = cut ? `The first ${grouped(rows.length)}` : `All ${grouped(rows.length)}`;
  const nobody = `${grouped(unowned)}${cut ? ` of the first ${grouped(rows.length)}` : ""} ${unowned === 1 ? "has" : "have"} no Active owner`;
  const most = Math.max(1, ...rows.map((r) => r.commits * r.lines));
  const shown = all ? rows : rows.slice(0, SHOWN);
  const note =
    rank === "complexity"
      ? "Ordered by commits times indentation complexity in place of lines."
      : "A Hotspot is a file in the top quarter for both. Every band is worth twice the one below it: commits times lines.";
  return (
    <div className="flex flex-col border-b border-line-default lg:flex-row">
      <section
        aria-labelledby="risk-hotspots"
        className="flex min-w-0 flex-col gap-5 p-6 max-lg:hidden lg:flex-[748_1_0]"
      >
        <PaneHeader id="risk-hotspots" title={hotTitle(hotspotCount)} note={note} />
        {rows.length > 0 && (
          <Hotspots
            label={hotTitle(hotspotCount)}
            files={dots}
            height={420}
            width={700}
            onSelect={(path) => onOpen?.(to.file(path))}
          />
        )}
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {rows.some(mine) && <Dot tone="data-you" words="Yours" />}
            <Dot tone="data-amount-5" words="Somebody Active" />
            <Presence state="quiet" />
            <Presence state="gone" />
            <span className="type-small-13 text-secondary">{nobody}</span>
          </div>
        )}
      </section>
      {rows.length > 0 && (
        <section
          aria-labelledby="risk-highest"
          className="flex min-w-0 flex-col gap-3.5 border-line-default px-6 pt-6 pb-5 max-lg:hidden lg:flex-[450_1_0] lg:border-l"
        >
          <PaneHeader
            id="risk-highest"
            title="Start with these"
            note="The highest first: commits, lines, and how many commits were fixes."
          />
          <div className="flex flex-col">
            {shown.map((r) => (
              <div
                key={r.path}
                className={cx(
                  "relative flex h-13 items-center gap-2.5 border-b border-line-subtle last:border-b-0 hov:bg-surface-hover",
                  rowRing,
                )}
              >
                {r.owner ? (
                  <Person
                    name={r.owner.name}
                    login={r.owner.login ?? logins.get(r.owner.id) ?? null}
                    who={mine(r) ? "you" : "somebody"}
                    size={20}
                    hideName
                    className="shrink-0"
                  />
                ) : (
                  <Avatar login={null} name="?" size={20} />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <Stretch
                    href={href(to.file(r.path))}
                    title={r.path}
                    className="truncate type-body-14-medium text-primary"
                  >
                    {r.name}
                  </Stretch>
                  <Whose row={r} mine={mine(r)} className="type-small-13 text-tertiary" />
                </span>
                <span className="w-8 shrink-0 text-right type-body-14 whitespace-nowrap text-primary">
                  {grouped(r.commits)}
                  <span className="sr-only"> commits</span>
                </span>
                <span className="w-12 shrink-0 text-right type-body-14 whitespace-nowrap text-secondary">
                  {grouped(r.lines)}
                  <span className="sr-only"> lines</span>
                </span>
                <span className="w-16 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary">
                  {many(r.fixes, "fix", "fixes")}
                </span>
              </div>
            ))}
          </div>
          {rows.length > SHOWN && (
            <More
              href={href({ view: all ? undefined : "hotspots" })}
              words={all ? `Show the first ${SHOWN}` : every}
            />
          )}
        </section>
      )}
      <section aria-labelledby="risk-hotspots-phone" className="flex flex-col gap-4 py-6 lg:hidden">
        <div className="px-4">
          <PaneHeader
            lead
            id="risk-hotspots-phone"
            title={hotTitle(hotspotCount)}
            note="The highest first. A bar is commits times lines."
          />
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {(all ? rows : rows.slice(0, PHONE_SHOWN)).map((r) => (
            <li
              key={r.path}
              className={cx(
                "relative flex flex-col gap-2 border-t border-line-subtle px-4 py-3 first:border-t-0",
                rowRing,
              )}
            >
              <span className="flex gap-2">
                <span className="flex min-w-0 flex-1 flex-col">
                  <Stretch
                    href={href(to.file(r.path))}
                    title={r.path}
                    className="truncate type-body-14-medium text-primary max-sm:type-body-16-medium"
                  >
                    {r.name}
                  </Stretch>
                  <Whose row={r} mine={mine(r)} className="type-body-14 text-secondary" />
                </span>
                <span className="flex shrink-0 flex-col items-end">
                  <span className="type-body-14 text-primary max-sm:type-body-16">
                    {many(r.commits, "commit", "commits")}
                  </span>
                  <span className="type-body-14 text-secondary">
                    {many(r.lines, "line", "lines")}
                  </span>
                </span>
              </span>
              <span aria-hidden className="block h-1.5 rounded-full bg-data-track">
                <span
                  className={cx(
                    "block h-full rounded-full",
                    mine(r) ? "bg-data-you" : "bg-data-amount-5",
                  )}
                  style={{ width: `${Math.max(1, ((r.commits * r.lines) / most) * 100)}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
        {rows.length > PHONE_SHOWN && (
          <div className="px-4">
            <More
              href={href({ view: all ? undefined : "hotspots" })}
              words={all ? `Show the first ${PHONE_SHOWN}` : every}
              phone
            />
          </div>
        )}
      </section>
    </div>
  );
}

function Whose({ row, mine, className }: { row: HotRow; mine: boolean; className: string }) {
  const who = mine ? "yours" : row.owner ? firstName(row.owner.name) : "nobody";
  return (
    <span className={cx("flex min-w-0", className)}>
      {row.folder && <span className="truncate">{row.folder}</span>}
      <span className="shrink-0 whitespace-pre">{row.folder ? `, ${who}` : who}</span>
    </span>
  );
}

function Dot({ tone, words }: { tone: string; words: string }) {
  return (
    <span className="inline-flex items-center gap-1.75">
      <span aria-hidden className="size-2 rounded-full" style={{ background: `var(--${tone})` }} />
      <span className="type-small-13 text-secondary">{words}</span>
    </span>
  );
}

function More({
  href,
  words,
  phone,
}: {
  href: string | undefined;
  words: string;
  phone?: boolean;
}) {
  return (
    <Pressable
      href={href}
      className={cx(
        "flex w-fit items-center gap-1 rounded-sm no-underline hov:underline",
        phone ? "h-12 type-body-14-medium text-primary" : "h-6 type-body-14 text-primary",
        ringInside,
      )}
    >
      {words}
      <ChevronRight size={phone ? 18 : 16} className="text-tertiary" aria-hidden />
    </Pressable>
  );
}

const TABS: readonly { value: PairTab; label: string }[] = [
  { value: "pairs", label: "Across folders" },
  { value: "same", label: "Same folder" },
  { value: "groups", label: "Groups" },
  { value: "files", label: "Files" },
];

function pairsTitle(n: number, same: boolean): string {
  const where = same ? "in the same folder" : "in different folders";
  if (n === 0) return `No two files ${where} keep changing together`;
  if (n === 1) return `One pair ${where} keeps changing together`;
  return `${capital(inWords(n))} pairs ${where} keep changing together`;
}

function Pairs({
  pairs,
  pairCount,
  same,
  sameCount,
  groups,
  files,
  tab,
  file,
  href,
  onTab,
}: RiskViewProps) {
  const current = tab ?? "pairs";
  const touching = file
    ? [...pairs, ...same].filter((c) => c.first === file || c.second === file)
    : [];
  const rows = pairRows(
    file ? touching : current === "same" ? same : tab ? pairs : pairs.slice(0, PAIRS_SHOWN),
  );
  const title = file
    ? touching.length === 0
      ? `Nothing changes with ${file.slice(file.lastIndexOf("/") + 1)} often enough to say`
      : `${capital(inWords(touching.length))} ${touching.length === 1 ? "file changes" : "files change"} with ${file.slice(file.lastIndexOf("/") + 1)}`
    : current === "groups"
      ? groups.length === 0
        ? "No group of files keeps changing together"
        : `${capital(inWords(groups.length))} ${groups.length === 1 ? "group" : "groups"} of files change as one`
      : current === "files"
        ? `${capital(inWords(files.length))} ${files.length === 1 ? "file" : "files"} drag others along`
        : pairsTitle(current === "same" ? sameCount : pairCount, current === "same");
  const note =
    !file && current === "groups"
      ? "Files of one folder that are committed together."
      : !file && current === "files"
        ? "How many files each one keeps changing with."
        : rows.length === 0
          ? "A pair is two files that are often changed by the same commit."
          : "A bar is every commit that changed either file. The strong part in the middle changed both.";
  const scale = pairScale(rows);
  return (
    <section
      aria-labelledby="risk-pairs"
      className={cx(
        "flex flex-col gap-3 px-6 pt-6 pb-4 max-sm:px-4",
        !tab && !file && "max-sm:hidden",
      )}
    >
      <PaneHeader id="risk-pairs" title={title} note={note}>
        {(file ||
          (!tab && (pairCount > PAIRS_SHOWN || sameCount + groups.length + files.length > 0))) && (
          <More
            href={href(file ? { file: undefined, tab: "pairs" } : { tab: "pairs" })}
            words="All pairs"
          />
        )}
      </PaneHeader>
      {tab && !file && onTab && (
        <Choice
          label="What changes together"
          value={current}
          options={TABS}
          onChange={onTab}
          className="w-fit"
        />
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {!file && current === "groups"
          ? groups.map((g) => (
              <Row key={g.folder + g.files.join()}>
                <Path path={g.folder} strong className="flex-1" />
                <span className="type-small-13 text-secondary">
                  {`${many(g.file_count, "file", "files")} in ${many(g.together, "commit", "commits")}`}
                </span>
                <span className="w-11 text-right type-body-14 text-primary">
                  {share(g.degree * 100, 100)}
                </span>
              </Row>
            ))
          : !file && current === "files"
            ? files.map((f) => (
                <Row key={f.path}>
                  <span className="min-w-0 flex-1">
                    <Stretch href={href(to.file(f.path))} className="block">
                      <Path path={f.path} strong />
                    </Stretch>
                  </span>
                  <span className="type-small-13 text-secondary max-sm:hidden">
                    {`most with ${f.strongest.slice(f.strongest.lastIndexOf("/") + 1)}`}
                  </span>
                  <span className="w-30 shrink-0 text-right type-small-13 text-secondary">
                    {`${many(f.partners, "file", "files")}, ${f.cross_folder} elsewhere`}
                  </span>
                </Row>
              ))
            : rows.map((r) => <Pair key={`${r.a} ${r.b}`} row={r} scale={scale} href={href} />)}
      </ul>
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <li
      className={cx(
        "relative flex min-h-11.5 items-center gap-5 border-b border-line-subtle last:border-b-0",
        rowRing,
      )}
    >
      {children}
    </li>
  );
}

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function Twin({ path }: { path: string; strong?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col py-1" title={path}>
      <span className="truncate type-body-14-medium text-primary">{nameIn(path)}</span>
      <span className="truncate type-small-13 text-tertiary">
        {path.slice(0, -nameIn(path).length - 1)}
      </span>
    </span>
  );
}

function Pair({ row, scale, href }: { row: PairRow; scale: number; href: RiskViewProps["href"] }) {
  const of = (n: number) => `${(n / scale) * 100}%`;
  const half = row.both / 2;
  const Side = nameIn(row.a) === nameIn(row.b) ? Twin : Path;
  return (
    <Row>
      <span className="flex min-w-0 flex-1 justify-end">
        <Pressable
          href={href(to.file(row.a))}
          className={cx("min-w-0 rounded-sm no-underline hov:underline", ringInside)}
        >
          <Side path={row.a} strong />
        </Pressable>
      </span>
      <span
        aria-hidden
        className="relative h-6 w-79 shrink-0 max-xl:w-48 max-lg:w-32 max-md:hidden"
      >
        <span
          className="absolute top-1.75 h-2.5 rounded-[2px] bg-data-rest"
          style={{
            left: `calc(50% - ${of(half + row.onlyA)})`,
            width: `calc(${of(row.onlyA)} - 1.5px)`,
          }}
        />
        <span
          className="absolute top-0.75 h-4.5 rounded-[2px] bg-data-amount-5"
          style={{ left: `calc(50% - ${of(half)})`, width: of(row.both) }}
        />
        <span
          className="absolute top-1.75 h-2.5 rounded-[2px] bg-data-rest"
          style={{
            left: `calc(50% + ${of(half)} + 1.5px)`,
            width: `calc(${of(row.onlyB)} - 1.5px)`,
          }}
        />
      </span>
      <span className="flex min-w-0 flex-1">
        <Pressable
          href={href(to.file(row.b))}
          className={cx("min-w-0 rounded-sm no-underline hov:underline", ringInside)}
        >
          <Side path={row.b} strong />
        </Pressable>
      </span>
      <span className="w-11 shrink-0 text-right type-body-14 text-primary">
        {share(row.degree * 100, 100)}
      </span>
      <span className="w-22 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary max-sm:hidden">
        {many(row.both, "commit", "commits")}
      </span>
    </Row>
  );
}
