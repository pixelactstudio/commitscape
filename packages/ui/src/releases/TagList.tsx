import { Selector } from "@astryxdesign/core/Selector";
import type { HostedReleaseRow, ReleaseRow, Releases } from "@commitscape/data";
import { date, grouped, many } from "../format";
import { Panel } from "../kit/layout";
import type { Route } from "../route";
import type { ScreenProps } from "../screens/props";
import { hasRange, UNRELEASED } from "./picker";
import { familyLabel } from "./Rhythm";

const DEFAULT_FAMILY = "~default";
const EVERY_LINE = "~every";

function Filters({ data, lines, route, go }: { data: Releases; lines: string[]; route: Route; go: ScreenProps["go"] }) {
  const families = [
    { value: DEFAULT_FAMILY, label: `${familyLabel(data.main_family)} (main)` },
    ...(data.families ?? []).filter((f) => f.family !== null && f.family !== data.main_family).map((f) => ({ value: f.family ?? "", label: `${familyLabel(f.family)} (${grouped(f.tags)})` })),
    { value: "all", label: "Every family" },
  ];
  const channels = [
    { value: "stable", label: "Stable" },
    { value: "pre-release", label: "Pre-releases" },
    { value: "all", label: "Every channel" },
  ];
  const lineOptions = [{ value: EVERY_LINE, label: "Every line" }, ...lines.map((l) => ({ value: l, label: l }))];
  if (route.rline && !lines.includes(route.rline)) lineOptions.push({ value: route.rline, label: route.rline });
  return (
    <div className="flex flex-wrap gap-2 px-5 pb-3">
      <Selector label="Family" size="sm" value={route.family ?? DEFAULT_FAMILY} onChange={(v: string) => go({ family: v === DEFAULT_FAMILY ? undefined : v, rline: undefined, tag: undefined, base: undefined }, true)} options={families} width={180} />
      <Selector label="Channel" size="sm" value={route.channel ?? "stable"} onChange={(v: string) => go({ channel: v === "stable" ? undefined : v, tag: undefined, base: undefined }, true)} options={channels} width={140} />
      <Selector label="Line" size="sm" value={route.rline ?? EVERY_LINE} onChange={(v: string) => go({ rline: v === EVERY_LINE ? undefined : v, tag: undefined, base: undefined }, true)} options={lineOptions} width={120} />
    </div>
  );
}

function TagLine({ r }: { r: ReleaseRow }) {
  if (r.name === UNRELEASED) {
    return (
      <span className="type-caption tnum">
        {many(r.commits, "commit", "commits")}, {many(r.people, "person", "people")} {r.base ? `since ${r.base}` : "with no stable tag before"}
      </span>
    );
  }
  if (!hasRange(r)) return <span className="type-caption">No Release range</span>;
  return (
    <span className="type-caption tnum">
      {many(r.commits, "commit", "commits")}, {many(r.people, "person", "people")}
      {r.first_time > 0 && <>, {grouped(r.first_time)} new</>}
      {!r.mainline && <>, on a branch</>}
    </span>
  );
}

const STEP_WORDS: Record<string, string> = { major: "major", minor: "minor", patch: "patch" };

function Marks({ r }: { r: HostedReleaseRow }) {
  const marks = [r.step ? STEP_WORDS[r.step] : null, r.channel === "pre-release" ? "pre-release" : null, r.breaking > 0 ? `${grouped(r.breaking)} breaking` : null].filter((m): m is string => m !== null);
  const github = r.github?.name && r.github.name !== r.name ? r.github.name : null;
  if (marks.length === 0 && !github) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 type-micro">
      {marks.map((m) => (
        <span key={m} className={`rounded-full border border-line px-1.5 ${m.endsWith("breaking") ? "text-removed" : ""}`}>
          {m}
        </span>
      ))}
      {github && <span className="min-w-0 truncate" title={`GitHub release: ${github}`}>{github}</span>}
    </span>
  );
}

/** Every listed tag, newest first, with the Unreleased work on HEAD at the top: filtered by family, channel and release line, each with its commits, people, step and GitHub release name. */
export function TagList({ data, rows, lines, total, chosen, route, go }: { data: Releases; rows: ReleaseRow[]; lines: string[]; total: number; chosen: string; route: Route; go: ScreenProps["go"] }) {
  const shown = data.tags.length;
  return (
    <Panel title="Tags" description={shown < total ? `The newest ${grouped(shown)} of ${many(total, "tag", "tags")}` : `${many(total, "tag", "tags")}, newest first`} padding={0}>
      <Filters data={data} lines={lines} route={route} go={go} />
      <ol aria-label="Tags" className="m-0 flex max-h-[70vh] list-none flex-col overflow-y-auto border-t border-separator p-0 pb-2">
        {rows.map((r) => {
          const on = r.name === chosen;
          const head = r.name === UNRELEASED;
          return (
            <li key={r.name} className="border-t border-separator first:border-t-0">
              <button type="button" aria-current={on ? "true" : undefined} onClick={() => go({ tag: r.name, base: undefined })} className={`plain-button row-hover flex w-full flex-col gap-1 px-5 py-3 text-start ${on ? "bg-sunken" : ""}`}>
                <span className="flex min-w-0 items-center justify-between gap-2">
                  <span className={`truncate type-ui ${head ? "" : "mono"} ${on ? "font-semibold text-primary" : "text-primary"}`}>{head ? "Unreleased" : r.name}</span>
                  <span className="flex-none type-caption tnum">{head ? (data.unreleased?.days_waiting != null ? `waiting ${many(data.unreleased.days_waiting, "day", "days")}` : "") : date(r.time)}</span>
                </span>
                <TagLine r={r} />
                {!head && <Marks r={r} />}
              </button>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
