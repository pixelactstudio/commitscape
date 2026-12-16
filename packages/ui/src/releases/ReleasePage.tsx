import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Users } from "lucide-react";
import {
  NOT_IN_REPORT,
  TOP_MAX,
  totalOf,
  type Params,
  type HostedRelease,
  type HostedReleaseRow,
  type HostedReleases,
  type ReleaseReport,
} from "@commitscape/data";
import { copyText } from "../clipboard";
import { useData, useSource } from "../data";
import { compact, date, grouped, many } from "../format";
import { EntityLink } from "../kit/link";
import * as to from "../to";
import { Avatar, Badge, Delta, Fact, Legend, Signed, Swatch, cx } from "../sheet/atoms";
import { Button } from "../sheet/controls";
import { GitHubMark } from "../sheet/icons";
import { Col, Columns, Hero, Ledger, RuleH, RuleV, SecHead, Section, Rows } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { clock, kindOf } from "../commits/stream";
import { useRepo } from "../story/context";
import { Units } from "./Units";
import { Donut } from "../charts/Donut";
import { fill } from "../sheet/tones";
import { SEVEN, SEVEN_WORDS, sevenKinds } from "../story/kinds";
import { kindTone } from "../sheet/tones";
import { useIsYou } from "../story/context";
import { filled, notesOf, stepOf, STEP_WORDS, stepTone, waitWords, type StepKey } from "./model";
import { releaseAsk, UNRELEASED, unreleasedRow } from "./picker";
import type { ScreenProps } from "../screens/props";

const NOTES_SHOWN = 4;
const RELEASES = { top: TOP_MAX, channel: "all" };

/** One release against its base: its head and readings, how it built up from its base to its tag, its notes, its people and the Areas its commits landed in. */
export function ReleasePage({ go, tag }: ScreenProps & { tag: string }) {
  const list = useData<HostedReleases>("/api/releases", RELEASES);
  const anyPair = useSource().ranges === true;
  const rows = list.data?.tags ?? [];
  const head =
    tag === UNRELEASED && list.data ? unreleasedRow(list.data, Number.MAX_SAFE_INTEGER) : null;
  const row = tag === UNRELEASED ? head : (rows.find((r) => r.name === tag) ?? null);
  if (!row) {
    return (
      <Section last>
        <SectionState
          title={`No tag named ${tag}`}
          text="It may have been deleted since the last Build."
          action={{ label: "Every release", onClick: () => go({ tag: undefined }) }}
          minHeight={320}
        />
      </Section>
    );
  }
  const ask = releaseAsk(rows, row, undefined, anyPair);
  if (ask.kind !== "ask") {
    return (
      <Section last>
        <SectionState
          title={`${tag} has no Release range`}
          text={
            ask.kind === "none" ? ask.why : "This Report holds only each tag’s default comparison."
          }
          action={{ label: "Every release", onClick: () => go({ tag: undefined }) }}
          minHeight={320}
        />
      </Section>
    );
  }
  return (
    <Loaded
      go={go}
      tag={tag}
      row={tag === UNRELEASED ? null : row}
      params={ask.params}
      releases={list.data}
    />
  );
}

function Loaded({
  go,
  tag,
  row,
  params,
  releases,
}: {
  go: ScreenProps["go"];
  tag: string;
  row: HostedReleaseRow | null;
  params: Params;
  releases: HostedReleases | null;
}) {
  const { data, error } = useData<HostedRelease>("/api/release", params);
  const repo = useRepo();
  const isYou = useIsYou();
  if (error || !data) {
    return (
      <Section last>
        <SectionState
          kind={error && error !== NOT_IN_REPORT ? "error" : "empty"}
          title={
            error === NOT_IN_REPORT
              ? "This Report does not hold this release"
              : "This release could not be read"
          }
          text={
            error === NOT_IN_REPORT
              ? "A Shared Report holds the newest tags only."
              : (error ?? "There is no Release range from the tag it is compared with.")
          }
        />
      </Section>
    );
  }
  const r = data;
  const un = tag === UNRELEASED;
  const step: StepKey | null = row ? stepOf(row) : null;
  const stable = (releases?.tags ?? [])
    .filter((t) => t.version && t.channel !== "pre-release")
    .sort((a, b) => b.time - a.time);
  const latest = stable[0]?.name ?? null;
  const previous =
    step && step !== "pre"
      ? stable.find((t) => t.time < r.tag_time && stepOf(t) === step)
      : undefined;
  const firsts = r.people.filter((p) => p.first_time).length;
  const people = totalOf(r, "people", r.people);
  const areas = totalOf(r, "areas", r.areas);
  const github = data.github ?? row?.github ?? null;
  const days = r.build_up ?? [];
  const marks = (releases?.tags ?? [])
    .filter(
      (t) =>
        t.version &&
        t.channel === "pre-release" &&
        r.base_time !== null &&
        t.time > r.base_time &&
        t.time < r.tag_time,
    )
    .map((t) => ({ at: t.time, label: `${t.pre ?? t.name}, ${shortDate(t.time)}` }))
    .slice(-2);
  const pres = (releases?.tags ?? []).filter(
    (t) =>
      t.version &&
      t.channel === "pre-release" &&
      r.base_time !== null &&
      t.time > r.base_time &&
      t.time < r.tag_time,
  );
  const busy = days.filter((d) => d.kinds.some((k) => k.commits > 0)).length;
  const span =
    r.base_time !== null ? Math.max(1, Math.round((r.tag_time - r.base_time) / 86_400)) : null;
  const yours = r.people.find((p) => isYou(p.person));
  const title = un ? "Unreleased work" : r.tag;
  return (
    <div className="flex w-full flex-col">
      <section
        aria-label={title}
        className="flex w-full flex-col gap-6 px-4 pt-6 pb-6 sm:px-sheet-pad"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {step ? (
                <Swatch
                  shape={filled(step) ? "diamond" : "hollow"}
                  size={18}
                  tone={stepTone(step)}
                />
              ) : (
                <Swatch shape="dashed" size={14} colour="var(--color-text-tertiary)" />
              )}
              <h2 className="m-0 t-display text-ink">{title}</h2>
              {step && <Badge tone={stepTone(step)}>{STEP_WORDS[step]}</Badge>}
              {row && (
                <Badge outline>{row.channel === "pre-release" ? "Pre-release" : "Stable"}</Badge>
              )}
              {row && row.name === latest && <Badge outline>Latest</Badge>}
            </div>
            <p className="m-0 t-body text-ink-2">
              {un
                ? `Commits on main since ${r.base ?? "the first commit"}`
                : `Tagged ${date(r.tag_time)} at ${clock(r.tag_time, 0)} UTC`}
              {r.base && r.days_since_base !== null && !un && (
                <span className="text-ink-3">
                  {" "}
                  · {many(r.days_since_base, "day", "days")} after {r.base}
                </span>
              )}
              {row?.commit && (
                <span className="t-mono text-ink-3"> · {row.commit.slice(0, 7)}</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(github?.url || (repo && !un)) && (
              <Button
                icon={GitHubMark}
                label="The release on GitHub"
                href={
                  github?.url ??
                  `https://github.com/${repo?.owner}/${repo?.name}/releases/tag/${encodeURIComponent(r.tag)}`
                }
                external
                variant="ghost"
              />
            )}
            <CopyNotes text={r.notes} />
          </div>
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:gap-0">
          <Reading
            label="Commits"
            value={
              <EntityLink to={to.releaseCommits(r.tag, r.base)} title="These commits, listed">
                {grouped(r.commits)}
              </EntityLink>
            }
            sub={`from ${many(people, "person", "people")}`}
          />
          <RuleV className="mx-6 sm:block" />
          <Reading
            label="Changes"
            value={many(r.files, "file", "files")}
            sub={
              r.lines_added !== null && r.lines_removed !== null
                ? `${compact(r.lines_added)} lines added, ${compact(r.lines_removed)} removed`
                : (r.lines_note ?? "lines not counted")
            }
          />
          <RuleV className="mx-6 sm:block" />
          <Reading
            label="Waited"
            value={r.wait_median_days === null ? "–" : waitWords(r.wait_median_days * 86_400)}
            sub={
              r.wait_p90_days !== null
                ? `median, ${waitWords(r.wait_p90_days * 86_400)} at p90`
                : "median"
            }
          />
          <RuleV className="mx-6 sm:block" />
          <Reading
            label="Pull requests"
            value={grouped(r.pulls.length)}
            sub="named in its commits"
          />
          <RuleV className="mx-6 sm:block" />
          <Reading
            label="Breaking"
            value={many(r.breaking, "commit", "commits")}
            sub={r.reverts > 0 ? `and ${many(r.reverts, "revert", "reverts")}` : "and no reverts"}
          />
        </div>
      </section>
      <RuleH />
      <Hero
        ledger={
          <Ledger
            label="Commits"
            figure={grouped(r.commits)}
            below={
              previous ? (
                <Delta
                  value={r.commits - previous.commits}
                  against={`on ${previous.name}, the last ${STEP_WORDS[stepOf(previous)].toLowerCase()}`}
                />
              ) : undefined
            }
            rows={[
              {
                label: "People",
                value: grouped(people),
                aux: firsts > 0 ? `${grouped(firsts)} first time` : undefined,
              },
              ...(yours
                ? [
                    {
                      label: "Yours",
                      value: grouped(yours.commits),
                      aux:
                        r.commits > 0
                          ? `${Math.round((yours.commits * 100) / r.commits)}%`
                          : undefined,
                    },
                  ]
                : []),
              { label: "Areas", value: grouped(areas) },
              { label: "Commit Scopes", value: grouped(r.scopes.length) },
              {
                label: "Days with commits",
                value: grouped(busy),
                aux: span !== null ? `of ${grouped(span)}` : undefined,
              },
              ...(pres.length > 0
                ? [
                    {
                      label: "Pre-releases",
                      value: grouped(pres.length),
                      aux: pres
                        .slice(-2)
                        .map((t) => t.pre ?? t.name)
                        .join(" and "),
                    },
                  ]
                : []),
              {
                label: "Bots",
                value: grouped(r.bots.length),
                aux: r.bots.length > 0 ? "counted apart" : undefined,
              },
            ]}
          />
        }
        head={
          <SecHead
            title="What went in"
            sub="A block a commit, on the day it reached main, in its Commit Kind's colour. Weekends are shaded."
          />
        }
        chart={
          days.length > 0 ? (
            <Units
              days={days}
              from={r.base_time ?? days[0]?.day ?? r.tag_time}
              to={r.tag_time}
              start={
                r.base ? `after ${r.base}, ${shortDate(r.base_time ?? 0)}` : "from the first commit"
              }
              end={un ? "now" : `${r.tag}, ${shortDate(r.tag_time)}`}
              marks={marks}
            />
          ) : r.build_up === undefined ? (
            <SectionState
              title="The days show after the next Build"
              text="This Report was read before releases kept their days."
              minHeight={220}
            />
          ) : (
            <SectionState
              title="Nothing went in"
              text="No commit reached main between the two tags."
              minHeight={220}
            />
          )
        }
        foot={<Legend items={SEVEN.map((k) => ({ label: SEVEN_WORDS[k], tone: kindTone(k) }))} />}
        footRight={
          r.wait_median_days !== null ? (
            <Fact
              label="Half waited under"
              value={waitWords(r.wait_median_days * 86_400)}
              aux={un ? "so far" : "for the tag"}
            />
          ) : undefined
        }
      />
      <Section label="Notes, people and Areas" last>
        <Columns>
          <Col>
            <Notes release={r} />
          </Col>
          <div className="flex min-w-0 flex-col gap-10 lg:w-[360px] lg:flex-none">
            <Kinds release={r} />
            <People
              release={r}
              onPerson={(id) => go({ screen: "people", id, tab: undefined, tag: undefined })}
            />
            <Areas release={r} total={areas} />
          </div>
        </Columns>
      </Section>
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (t: number) => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

function Reading({ label, value, sub }: { label: string; value: ReactNode; sub: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="t-small text-ink-3">{label}</span>
      <span className="t-figure-m text-ink">{value}</span>
      <span className="t-small text-ink-2">{sub}</span>
    </div>
  );
}

function Notes({ release }: { release: ReleaseReport }) {
  const groups = notesOf(release.notes);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const by =
    release.notes_by === "kind"
      ? "Commit Kind"
      : release.notes_by === "scope"
        ? "Commit Scope"
        : "Area";
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Notes"
        sub={`The release notes, written from the commits and grouped by ${by}.`}
      />
      {groups.length === 0 ? (
        <SectionState
          title="No notes"
          text={release.why_empty ?? "No commit in this release."}
          minHeight={160}
        />
      ) : (
        groups.map((g) => {
          const full = open.has(g.title);
          const shown = full ? g.items : g.items.slice(0, NOTES_SHOWN);
          const k = kindOf(
            Object.entries({
              Features: "features",
              Fixes: "fixes",
              Performance: "performance",
              Documentation: "docs",
              Docs: "docs",
              Refactors: "refactors",
              Tests: "tests",
              Style: "style",
              "Build and CI": "build and CI",
              Chores: "chores",
              Reverts: "reverts",
            }).find(([t]) => g.title.startsWith(t))?.[1] ?? "other",
          );
          return (
            <div key={g.title} className="flex flex-col">
              <div className="flex h-8 items-center gap-2">
                {release.notes_by === "kind" || /^Breaking/.test(g.title) ? (
                  <Swatch tone={/^Breaking/.test(g.title) ? "gone" : k.tone} />
                ) : null}
                <span
                  className={cx(
                    "t-body-m text-ink",
                    release.notes_by === "scope" && !/^Breaking/.test(g.title) && "t-mono-m",
                  )}
                >
                  {g.title}
                </span>
                <span className="inline-flex h-[18px] items-center rounded-full bg-hover px-1.5 text-[11px] font-medium text-ink-3 tabular-nums">
                  {g.items.length}
                </span>
                <span aria-hidden className="ms-2 h-px flex-1 bg-rule" />
              </div>
              {shown.map((n, i) => (
                <div key={i} className="flex min-h-8 items-center gap-2.5">
                  <span className="min-w-0 flex-1 t-body text-ink">{n.text}</span>
                  {n.pull !== null && (
                    <EntityLink
                      to={to.pull(n.pull)}
                      className="t-small text-ink-3 tabular-nums no-underline hover:underline"
                    >
                      #{n.pull}
                    </EntityLink>
                  )}
                </div>
              ))}
              {g.items.length > NOTES_SHOWN && (
                <button
                  type="button"
                  onClick={() => setOpen((s) => new Set(s).add(g.title))}
                  className={cx(
                    "plain-button h-7 self-start t-small text-ink-3 hover:text-ink",
                    full && "hidden",
                  )}
                >
                  {grouped(g.items.length - NOTES_SHOWN)} more
                </button>
              )}
            </div>
          );
        })
      )}
      {release.notes_left > 0 && (
        <p className="m-0 t-small text-ink-3">
          {grouped(release.notes_left)} more commits are left out past the notes’ cap.
        </p>
      )}
    </div>
  );
}

function Kinds({ release }: { release: ReleaseReport }) {
  const seven = sevenKinds(release.kinds).filter((k) => k.commits > 0);
  const total = seven.reduce((n, k) => n + k.commits, 0);
  const top = seven.reduce<(typeof seven)[number] | null>(
    (a, k) => (!a || k.commits > a.commits ? k : a),
    null,
  );
  return (
    <div className="flex flex-col gap-3">
      <SecHead title="Kinds" sub="Told from each commit's own words." />
      {total === 0 ? (
        <SectionState title="No Kinds told" minHeight={120} />
      ) : (
        <Donut
          label="The release's commits by Commit Kind"
          size={120}
          thick={16}
          figure={top ? `${Math.round((top.commits * 100) / total)}%` : undefined}
          unit={top?.word}
          parts={seven.map((k) => ({ label: k.word, value: k.commits, colour: fill(k.tone) }))}
        />
      )}
    </div>
  );
}

function People({ release, onPerson }: { release: ReleaseReport; onPerson: (id: number) => void }) {
  const list = release.people.slice(0, 7);
  const max = Math.max(1, ...list.map((p) => p.commits));
  const rest = release.people.slice(7);
  return (
    <div className="flex flex-col gap-3">
      <SecHead title="People" sub="Who made it, with their lines." />
      {list.length === 0 ? (
        <SectionState
          icon={Users}
          title="Only bots"
          text="No person made a commit in this release."
          minHeight={120}
        />
      ) : (
        <Rows>
          {list.map((p) => (
            <button
              key={p.person.id}
              type="button"
              onClick={() => onPerson(p.person.id)}
              className="plain-button row-hover flex h-[37px] w-full items-center gap-3 rounded-md px-2 text-start"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <Avatar login={p.person.login} name={p.person.name} size={20} />
                <span className="truncate t-body text-ink" title={p.person.name}>
                  {p.person.name}
                </span>
              </span>
              <Meter value={p.commits} max={max} width={64} className="hidden sm:block" />
              <span className="w-8 shrink-0 text-end t-body-m text-ink tabular-nums">
                {grouped(p.commits)}
              </span>
              <span className="hidden shrink-0 justify-end whitespace-nowrap sm:flex">
                {p.lines_added !== null ? (
                  <Signed added={p.lines_added} removed={p.lines_removed} short />
                ) : null}
              </span>
            </button>
          ))}
        </Rows>
      )}
      {rest.length > 0 && (
        <p className="m-0 px-2 t-small text-ink-3">
          {many(rest.length, "more person", "more people")} made{" "}
          {many(
            rest.reduce((s, p) => s + p.commits, 0),
            "commit",
            "commits",
          )}
          {rest.some((p) => p.first_time)
            ? `, ${grouped(rest.filter((p) => p.first_time).length)} of them for the first time`
            : ""}
        </p>
      )}
    </div>
  );
}

function Areas({ release, total }: { release: ReleaseReport; total: number }) {
  const max = Math.max(1, ...release.areas.map((a) => a.commits));
  return (
    <div className="flex flex-col gap-3">
      <SecHead title="Areas" sub="Where its commits landed." />
      {release.areas.length === 0 ? (
        <SectionState title="No files changed" minHeight={120} />
      ) : (
        <Rows>
          {release.areas.slice(0, 8).map((a) => (
            <div key={a.folder} className="flex h-[37px] items-center gap-3 px-2">
              <span className="flex min-w-0 flex-1">
                {a.folder === "" ? (
                  <span className="t-body text-ink">the root</span>
                ) : (
                  <AreaName path={a.folder} />
                )}
              </span>
              <span className="shrink-0 text-end t-small whitespace-nowrap text-ink-3 tabular-nums">
                {many(a.files, "file", "files")}
              </span>
              <Meter value={a.commits} max={max} width={64} />
              <span className="w-8 shrink-0 text-end t-body-m text-ink tabular-nums">
                {grouped(a.commits)}
              </span>
            </div>
          ))}
        </Rows>
      )}
      {total > Math.min(8, release.areas.length) && (
        <p className="m-0 px-2 t-small text-ink-3">
          {grouped(total - Math.min(8, release.areas.length))} more Areas
        </p>
      )}
    </div>
  );
}

function AreaName({ path }: { path: string }) {
  const parts = path.replace(/\/$/, "").split("/");
  const name = parts.at(-1) ?? path;
  const parent = parts.at(-2);
  const both = parent !== undefined && parent.length + name.length < 28;
  return (
    <span className="flex min-w-0 items-baseline t-body" title={path}>
      {both && <span className="shrink-0 whitespace-pre text-ink-3">{`${parent} / `}</span>}
      <EntityLink
        to={to.folder(path)}
        className="min-w-0 truncate font-medium text-ink no-underline hover:underline"
      >
        {name}
      </EntityLink>
    </span>
  );
}

function CopyNotes({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <>
      <Button
        icon={done ? Check : Copy}
        onClick={() => {
          void copyText(text).then(() => setDone(true));
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setDone(false), 2000);
        }}
      >
        {done ? "Copied" : "Copy notes"}
      </Button>
      <span role="status" className="sr-only">
        {done ? "The release notes are on the clipboard" : ""}
      </span>
    </>
  );
}

/** One release while it is read. */
export function ReleaseSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-4 px-4 py-8 sm:px-sheet-pad">
        <Skel w={240} h={28} />
        <Skel w={360} h={14} />
      </div>
      <RuleH />
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger />
        <div className="flex-1">
          <SkelBars />
        </div>
      </div>
      <RuleH />
      <div className="px-4 py-8 sm:px-sheet-pad">
        <SkelRows />
      </div>
    </div>
  );
}
