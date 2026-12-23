import type { ReactNode } from "react";
import {
  BRANCHES,
  COMMITS,
  DAY,
  DAYS_ALL,
  DEPENDENCIES,
  FILES,
  LINES_BY_DAY,
  PEOPLE,
  RELEASE_NOTES,
  RELEASES,
} from "@commitscape/ui/atlas";
import {
  ATLAS_BRANCHES,
  ATLAS_LAND,
  ATLAS_PACKAGES,
  HEAT_TONES,
  standingWithout,
} from "@commitscape/ui/atlas/drawings";
import {
  Avatar,
  CommitRow,
  Finding,
  PageBar,
  PaneHeader,
  ReleaseRow,
  SearchField,
} from "@commitscape/ui/ds";
import {
  ActivityDays,
  Drift,
  FilesLand,
  LifeLines,
  TakenAway,
  Terraces,
  Tide,
  Waits,
} from "@commitscape/ui/drawings";
import { compact, day, grouped } from "@commitscape/ui/format";
import { TERRAIN } from "@commitscape/ui/words";
import {
  HISTORY_START,
  HOLDERS,
  IDLE_PULLS,
  LINES,
  LINES_ADDED,
  LINES_REMOVED,
  LIVES,
  OPEN_PULLS,
  TOP_THREE_SHARE,
  YEAR_RELEASES,
  YEAR_START,
} from "./atlas";
import { Identity, LookAtFirst } from "./Overview";

const every = <T,>(list: readonly T[], n: number) => list.filter((_, i) => i % n === 0);
const LAND = every(ATLAS_LAND, 5);
const WITHOUT_JORDAN = standingWithout("jordan")(LAND);
const NOBODY = HOLDERS.at(-1)!.share + HOLDERS[0]!.share;

const act = DEPENDENCIES.filter((d) => d.priority === "Act").length;
const plan = DEPENDENCIES.filter((d) => d.priority === "Plan").length;

export const FINDINGS = {
  pulls: `${IDLE_PULLS} of ${OPEN_PULLS.length} open pull requests have not moved for 90 days`,
  terrain: `${compact(LINES)} lines in ${grouped(FILES.length)} files, in 10 folders`,
  people: `Three people made ${TOP_THREE_SHARE}% of the commits`,
  activity: `${compact(LINES_ADDED)} lines added and ${compact(LINES_REMOVED)} removed in 12 months`,
  commits: `${COMMITS[0]!.count} commits today, ${COMMITS[1]!.count} yesterday`,
  branches: `${BRANCHES.filter((b) => b.lastCommit > 90).length} of ${BRANCHES.length} branches have not moved in 90 days`,
  releases: `${RELEASES.length} releases, one every 41 days by the median`,
  risk: `Without Jordan, ${NOBODY}% of the code would have no Active owner`,
  deps: `${act} packages need action, ${plan} need a plan`,
};

function Sheet({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="h-full w-300 rounded-t-xl bg-surface-canvas pt-2">
      <div className="h-full overflow-hidden rounded-t-xl border border-line-default bg-surface-sheet">
        <PageBar as="div" title={title} actions={actions} />
        {children}
      </div>
    </div>
  );
}

function Lead({ title, note }: { title: string; note: string }) {
  return (
    <div className="w-225 px-6 pt-6 pb-4">
      <PaneHeader lead title={title} note={note} />
    </div>
  );
}

const lived = (width: number, rowHeight: number) => (
  <div className="flex">
    <ul className="w-30 shrink-0">
      {LIVES.map((p) => (
        <li
          key={p.id}
          className="flex items-center truncate type-small-13 text-primary"
          style={{ height: rowHeight }}
        >
          {p.name.split(" ")[0]}
        </li>
      ))}
    </ul>
    <div style={{ width }}>
      <LifeLines
        people={LIVES}
        start={HISTORY_START}
        label="When each person was there"
        rowHeight={rowHeight}
        width={width}
        quiet
        still
      />
    </div>
  </div>
);

const drift = (width: number, height: number) => (
  <Drift
    label="Every branch of atlas, as large as what it holds, further out the longer nobody commits"
    branches={ATLAS_BRANCHES}
    width={width}
    height={height}
  />
);

const taken = (width: number, height: number) => (
  <TakenAway
    label="The code of atlas with Jordan taken away"
    files={LAND}
    standing={WITHOUT_JORDAN}
    width={width}
    height={height}
    layout={{ turn: 5.7, gap: 3 }}
  />
);

const activity = (width: number) => (
  <ActivityDays
    label="Lines added and removed, day by day"
    added={LINES_BY_DAY.added}
    removed={LINES_BY_DAY.removed}
    start={YEAR_START}
    releases={YEAR_RELEASES}
    noun="line"
    up={200}
    width={width}
    still
  />
);

const packages = (width: number) => (
  <Terraces
    label="The packages of atlas, the further behind the higher"
    packages={ATLAS_PACKAGES}
    width={width}
  />
);

const waits = (width: number, height: number) => (
  <Waits
    items={OPEN_PULLS}
    label={FINDINGS.pulls}
    width={width}
    height={height}
    max={10500}
    still
  />
);

function Branch() {
  const b = BRANCHES[0]!;
  const columns = "grid grid-cols-[386px_132px_132px_1fr] items-center gap-3 px-6";
  return (
    <div>
      <div className={`${columns} h-10 border-b border-line-subtle type-small-13 text-tertiary`}>
        <span>Branch</span>
        <span>State</span>
        <span>Last commit</span>
        <span>Started</span>
      </div>
      <div className={`${columns} h-12 type-small-13 text-secondary`}>
        <span className="flex items-center gap-2">
          <Avatar login={null} name={PEOPLE[b.who]} size={24} />
          <span className="type-body-14-medium text-primary">{b.name}</span>
          {PEOPLE[b.who]}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-data-amount-5" />
          {b.state}
        </span>
        <span>1 hour ago</span>
        <span>{b.started} days ago</span>
      </div>
    </div>
  );
}

const shownCommits = COMMITS.slice(0, 2);
const releases = [...RELEASES].reverse().slice(0, 3);

/** The pictures of the ten pages, each the top of its page, 900 wide. */
export const WIDE: Record<string, ReactNode> = {
  overview: (
    <Sheet title="Overview">
      <div className="w-225">
        <Identity />
        <LookAtFirst />
      </div>
    </Sheet>
  ),
  pulls: (
    <Sheet title="Pull requests">
      <Lead
        title={FINDINGS.pulls}
        note="A dot is one pull request, further right the longer it has waited."
      />
      <div className="w-225 px-6">{waits(852, 220)}</div>
      <div className="mt-6 w-225 divide-y divide-line-default border-t border-line-default">
        <Finding
          level="watch"
          href="#"
          title={`${IDLE_PULLS} pull requests are Idle`}
          reason="Nobody has touched them for 90 days."
          action="Open pull requests"
        />
        <Finding
          level="good"
          href="#"
          title="First reviews come in 3h 40m"
          reason="It was 9h in the 12 months before."
          action="See how long each step takes"
        />
      </div>
    </Sheet>
  ),
  terrain: (
    <Sheet title={TERRAIN}>
      <Lead
        title={FINDINGS.terrain}
        note="An island is a folder and a column a file, higher with more lines."
      />
      <div className="w-225 px-6">
        <FilesLand
          label="Every file of atlas as land"
          files={LAND}
          width={852}
          height={540}
          rise={34}
          top={20}
          bottom={20}
          layout={{ turn: 5.7, gap: 3 }}
          tone={(i, l) => HEAT_TONES[LAND[l.columns[i]!.files[0]!]!.heat]!}
          describe={() => ({ title: "" })}
          names={(island, l) => ({ name: l.islands[island]!.name })}
        />
      </div>
    </Sheet>
  ),
  people: (
    <Sheet title="People">
      <Lead
        title={FINDINGS.people}
        note="A line a person, from their first commit to their last, thicker where they were busy."
      />
      <div className="w-225 px-6">{lived(730, 44)}</div>
    </Sheet>
  ),
  activity: (
    <Sheet title="Activity">
      <Lead
        title={FINDINGS.activity}
        note="Each day, lines added above the line and removed below it."
      />
      <div className="w-225 px-6">{activity(852)}</div>
    </Sheet>
  ),
  commits: (
    <Sheet title="Commits">
      <Lead
        title={FINDINGS.commits}
        note="Newest first, with the folder, the pull request and the lines."
      />
      <div className="w-225">
        {shownCommits.map((group) => (
          <div key={group.day}>
            <div className="flex h-10 items-center gap-2 border-y border-line-subtle bg-surface-sunken px-5 type-body-14-medium text-primary">
              {group.day}
              <span className="type-body-14 text-secondary">{group.count}</span>
            </div>
            {group.rows.map((c) => (
              <CommitRow
                key={c.id}
                title={c.subject}
                author={{ name: PEOPLE[c.who] }}
                folder={c.folder}
                pull={c.pull}
                added={c.added}
                removed={c.removed}
                time={c.time}
              />
            ))}
          </div>
        ))}
      </div>
    </Sheet>
  ),
  branches: (
    <Sheet
      title="Branches"
      actions={
        <SearchField value="" onChange={() => {}} label="Find a branch" className="mr-20" />
      }
    >
      <div className="flex flex-col gap-1 px-6 pt-7 pb-5">
        <h3 className="type-title-28 text-primary">{FINDINGS.branches}</h3>
        <p className="type-body-14 text-secondary">
          A piece of land is a branch. It is as large as the commits main does not have, and drifts
          further out the longer nobody commits.
        </p>
      </div>
      <div className="border-y border-line-default">{drift(1198, 460)}</div>
      <Branch />
    </Sheet>
  ),
  releases: (
    <Sheet title="Releases">
      <Lead title={FINDINGS.releases} note="Commits gather until a release takes them." />
      <div className="w-225 px-6">
        <Tide
          label="Commits waiting for a release, day by day"
          days={DAYS_ALL.slice(-364)}
          start={YEAR_START}
          releases={YEAR_RELEASES}
          height={260}
          width={852}
          still
        />
      </div>
      <div className="mt-4 w-225 border-t border-line-default">
        {releases.map((r) => (
          <ReleaseRow
            key={r.version}
            version={r.version}
            what={RELEASE_NOTES[r.version] ?? ""}
            day={day(r.at / DAY)}
            commits={r.commits ?? null}
          />
        ))}
      </div>
    </Sheet>
  ),
  risk: (
    <Sheet title="Risk">
      <Lead
        title={FINDINGS.risk}
        note="What stays keeps an Active owner. What lies flat in rust would have none."
      />
      <div className="w-225 px-6">{taken(852, 540)}</div>
    </Sheet>
  ),
  deps: (
    <Sheet title="Dependencies">
      <Lead title={FINDINGS.deps} note="The further behind a package is, the higher it stands." />
      <div className="w-225 px-6">{packages(852)}</div>
    </Sheet>
  ),
};

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden rounded-xl border border-line-strong bg-surface-sheet p-4">
      <div className="flex flex-col gap-1">
        <h3 className="type-title-28 text-primary">{title}</h3>
        <p className="type-body-14 text-secondary">{note}</p>
      </div>
      {children}
    </div>
  );
}

/** The same pages as a phone shows them, 358 wide, for the six questions the phone asks. */
export const NARROW: Record<string, ReactNode> = {
  pulls: (
    <Card
      title={FINDINGS.pulls}
      note="A dot is one pull request, further right the longer it has waited."
    >
      {waits(326, 200)}
    </Card>
  ),
  people: (
    <Card title={FINDINGS.people} note="A line a person, thicker where they were busy.">
      {lived(206, 36)}
    </Card>
  ),
  activity: (
    <Card title={FINDINGS.activity} note="Lines added above the line and removed below it.">
      {activity(326)}
    </Card>
  ),
  branches: (
    <Card
      title={FINDINGS.branches}
      note="A piece of land is a branch, as large as what main does not have."
    >
      <div className="-mx-4">{drift(356, 800)}</div>
    </Card>
  ),
  risk: (
    <Card title={FINDINGS.risk} note="What lies flat in rust would have no Active owner.">
      {taken(326, 420)}
    </Card>
  ),
  deps: (
    <Card title={FINDINGS.deps} note="The further behind a package is, the higher it stands.">
      {packages(326)}
    </Card>
  ),
};
