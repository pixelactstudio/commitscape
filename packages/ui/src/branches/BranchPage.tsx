import { useState, type ReactNode } from "react";
import { ArrowUpRight } from "@untitledui/icons";
import type { GitBranchDetail, GitConflict } from "@commitscape/data";
import { Avatar } from "../ds/Avatar";
import { Button } from "../ds/Button";
import { ChangeMark } from "../ds/ChangeMark";
import { Command } from "../ds/Command";
import { cx, ringInside } from "../ds/cx";
import { Fact } from "../ds/Fact";
import { PaneHeader } from "../ds/PaneHeader";
import { Person } from "../ds/Person";
import { WaitingPane } from "../ds/waiting";
import { EntityLink } from "../entityLink";
import { grouped, many, short } from "../format";
import * as to from "../to";
import { CopyCommand } from "./CopyCommand";
import {
  branchLine,
  deleteCommand,
  since,
  STATE_WORDS,
  type BranchFacts,
  type OpenState,
} from "./model";

export type BranchDetailState =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "signed-out" }
  | { state: "failed"; message: string }
  | { state: "kept"; detail: GitBranchDetail; live?: boolean; cut?: boolean };

export type BranchPageProps = {
  facts: BranchFacts;
  github: string;
  repo: string;
  detail: BranchDetailState;
  conflicts: readonly GitConflict[] | null;
  onBranches: () => void;
};

const TONE: Record<OpenState | "merged", string> = {
  flight: "bg-data-amount-5",
  waiting: "bg-data-quiet",
  abandoned: "bg-data-held ring-1 ring-line-control",
  merged: "bg-data-track ring-1 ring-line-control",
};

const FILES_SHOWN = 30;
const FILES_STEP = 50;
const CONFLICTS_SHOWN = 8;

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const pathOf = (name: string) => name.split("/").map(encodeURIComponent).join("/");

const treeOf = (github: string, name: string) => `${github}/tree/${pathOf(name)}`;

/** The address of a branch on GitHub. */
export const branchOnGitHub = treeOf;

const compareOnGitHub = (github: string, trunk: string, name: string) =>
  `${github}/compare/${pathOf(trunk)}...${pathOf(name)}`;

/** One branch on a page of its own: who made it and since when, the commits that its trunk lacks, the files it changes, its pull request and how it stands against the trunk. */
export function BranchPage({
  facts: f,
  github,
  repo,
  detail,
  conflicts,
  onBranches,
}: BranchPageProps) {
  const merged = f.state === "merged";
  const against = f.parent ?? f.trunk;
  return (
    <div className="@container flex w-full min-w-0 flex-col">
      <header className="flex flex-col gap-3 px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-5">
        <div className="flex flex-col gap-1">
          <h2 className="type-title-28 break-all text-primary">{f.name}</h2>
          <p className="type-body-14 text-secondary">{branchLine(f)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button href={treeOf(github, f.name)} trailing={ArrowUpRight} className="sm:hidden">
            Open on GitHub
          </Button>
          {f.pull && (
            <EntityLink
              to={to.pull(f.pull.number)}
              className="inline-flex h-9 items-center rounded-md border border-line-strong px-3 type-body-14-medium text-primary no-underline hov:bg-surface-hover"
            >
              Pull request #{f.pull.number}
            </EntityLink>
          )}
        </div>
      </header>
      <dl className="grid grid-cols-1 gap-x-10 gap-y-4 border-t border-line-default px-6 py-6 max-sm:px-4 @3xl:grid-cols-2 @6xl:grid-cols-3">
        <Fact
          name="By"
          value={
            <Person
              name={f.author}
              login={f.login}
              who={f.you ? "you" : "somebody"}
              size={20}
              wrap
            />
          }
        />
        <Fact
          name="State"
          value={
            <span className="flex items-center gap-2">
              <span aria-hidden className={cx("size-2.5 shrink-0 rounded-full", TONE[f.state])} />
              {f.state === "merged" ? (f.how ?? "Merged") : STATE_WORDS[f.state]}
            </span>
          }
          detail={merged ? `${f.trunk} already holds its work` : undefined}
        />
        <Fact
          name="Last commit"
          value={since(f.at, f.anchor)}
          detail={f.subject ? <span className="line-clamp-2 break-words">{f.subject}</span> : undefined}
        />
        <Fact
          name="Started"
          value={f.started === null ? "Not known" : since(f.started, f.anchor)}
          detail="When it left its parent"
        />
        {!merged && (
          <Fact
            name="Against"
            value={against}
            detail={
              <>
                {many(f.ahead, "commit", "commits")} ahead, {grouped(f.behind)} behind
              </>
            }
          />
        )}
        <Fact
          name="Pull request"
          value={
            f.pull ? (
              <EntityLink to={to.pull(f.pull.number)}>#{f.pull.number}</EntityLink>
            ) : (
              "None"
            )
          }
          detail={
            f.pull
              ? `${pullWords(f.pull.state, f.pull.draft)}: ${f.pull.title}`
              : merged
                ? undefined
                : "Nobody has opened one for it"
          }
        />
      </dl>
      {merged ? (
        <MergedPane name={f.name} trunk={f.trunk} repo={repo} />
      ) : (
        <Work
          f={f}
          github={github}
          detail={detail}
          conflicts={conflicts}
          onBranches={onBranches}
        />
      )}
    </div>
  );
}

function pullWords(state: string, draft?: boolean | null): string {
  if (state === "OPEN") return draft ? "Open as a draft" : "Open";
  if (state === "MERGED") return "Merged";
  return "Closed";
}

function MergedPane({ name, trunk, repo }: { name: string; trunk: string; repo: string }) {
  const command = deleteCommand([name]);
  return (
    <section
      aria-label="Delete it"
      className="flex flex-col gap-4 border-t border-line-default px-6 py-6 max-sm:px-4"
    >
      <PaneHeader
        title="It can go"
        note={`${trunk} already holds everything in it. It runs on a computer, in your copy of ${repo}.`}
      />
      <Command text={command} oneLine />
      <div>
        <CopyCommand command={command} label="Copy the command" primary />
      </div>
    </section>
  );
}

function Work({
  f,
  github,
  detail,
  conflicts,
  onBranches,
}: {
  f: BranchFacts;
  github: string;
  detail: BranchDetailState;
  conflicts: readonly GitConflict[] | null;
  onBranches: () => void;
}) {
  const [shown, setShown] = useState(FILES_SHOWN);
  if (detail.state === "loading")
    return (
      <div className="flex flex-col @5xl:grid @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="border-t border-line-default @5xl:border-r">
          <WaitingPane height={560} rows={11} shape="one" words="Reading the branch" />
        </div>
        <div className="border-t border-line-default @max-5xl:hidden">
          <WaitingPane
            height={560}
            rows={11}
            shape="one"
            className="[&>.wait-sign:last-child]:hidden"
          />
        </div>
      </div>
    );
  if (detail.state !== "kept")
    return (
      <section
        aria-label="Its work"
        className="flex flex-col items-start gap-3 border-t border-line-default px-6 py-6 max-sm:px-4"
      >
        <PaneHeader
          title={`${many(f.ahead, "commit", "commits")} that ${f.trunk} does not have`}
          note={
            detail.state === "signed-out"
              ? "Sign in with GitHub to read them. The commits and files of this branch are read from GitHub with your own access."
              : detail.state === "failed"
                ? detail.message
                : "The commits and files of this branch were not kept. GitHub has them."
          }
        />
        <div className="flex flex-wrap gap-3">
          <Button href={compareOnGitHub(github, f.trunk, f.name)} trailing={ArrowUpRight}>
            See the changes on GitHub
          </Button>
          <Button onClick={onBranches}>Every branch</Button>
        </div>
      </section>
    );
  const d = detail.detail;
  const listed = d.commits.length;
  const lines = d.added + d.removed;
  return (
    <div className="flex flex-col @5xl:grid @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section
        aria-label="Its commits"
        className="flex min-w-0 flex-col border-t border-line-default @5xl:border-r"
      >
        <div className="px-6 pt-6 pb-4 max-sm:px-4">
          <PaneHeader
            title={`${many(d.commitsTotal, "commit", "commits")} that ${f.trunk} does not have`}
            note={
              listed < d.commitsTotal
                ? detail.live
                  ? `The first ${grouped(listed)} it made, newest first.`
                  : `The newest ${grouped(listed)}, newest first.`
                : "Newest first."
            }
          />
        </div>
        <ul>
          {d.commits.map((c) => (
            <li
              key={c.sha}
              className="flex min-h-11 items-center gap-3 border-t border-line-subtle px-6 max-sm:px-4"
            >
              <Avatar login={null} name={c.author} size={20} />
              <EntityLink
                to={to.commit(c.sha)}
                title={c.subject}
                className="min-w-0 flex-1 truncate type-body-14 text-primary no-underline hover:underline"
              >
                {c.subject || "(no subject)"}
              </EntityLink>
              <span className="w-16 shrink-0 type-code-12 text-secondary max-sm:hidden">
                {c.sha.slice(0, 7)}
              </span>
              <span className="w-28 shrink-0 text-right type-small-13 whitespace-nowrap text-tertiary max-sm:hidden">
                {since(c.at, f.anchor)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <div className="flex min-w-0 flex-col">
        <section
          aria-label="Its files"
          className="flex min-w-0 flex-col border-t border-line-default"
        >
          <div className="px-6 pt-6 pb-4 max-sm:px-4">
            <PaneHeader
              title={`It changes ${many(d.filesTotal, "file", "files")}`}
              note={`Against ${d.against}: ${grouped(d.added)} lines added, ${grouped(d.removed)} removed${lines === 0 ? "" : ", most changed first"}.`}
            />
          </div>
          <ul>
            {d.files.slice(0, shown).map((file) => (
              <li
                key={file.path}
                title={file.path}
                className="flex min-h-10 items-center gap-2 border-t border-line-subtle px-6 max-sm:px-4"
              >
                <EntityLink
                  to={to.file(file.path)}
                  className="min-w-0 shrink-0 max-w-[55%] truncate type-body-14 text-primary no-underline hover:underline"
                >
                  {fileName(file.path)}
                </EntityLink>
                <span className="min-w-0 flex-1 truncate type-small-13 text-tertiary">
                  {file.path.slice(0, Math.max(0, file.path.lastIndexOf("/")))}
                </span>
                {file.added === null || file.removed === null ? (
                  <span className="shrink-0 type-small-13 text-tertiary">binary</span>
                ) : (
                  <>
                    <ChangeMark added={file.added} removed={file.removed} />
                    <span className="w-10 shrink-0 text-right type-small-13 text-primary">
                      +{short(file.added)}
                    </span>
                    <span className="w-10 shrink-0 text-right type-small-13 text-tertiary">
                      −{short(file.removed)}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
          {d.files.length > shown && (
            <button
              type="button"
              onClick={() => setShown(shown + FILES_STEP)}
              className={cx(
                "flex min-h-11 w-full cursor-pointer items-center border-t border-line-subtle px-6 type-body-14 text-primary max-sm:px-4",
                ringInside,
              )}
            >
              {d.files.length - shown <= FILES_STEP
                ? `Show the other ${grouped(d.files.length - shown)}`
                : `Show ${FILES_STEP} of ${grouped(d.files.length - shown)} more`}
            </button>
          )}
          {d.filesTotal > d.files.length && (
            <p className="border-t border-line-subtle px-6 py-3.5 type-small-13 text-tertiary max-sm:px-4">
              {many(d.filesTotal - d.files.length, "more file", "more files")} are not kept.
            </p>
          )}
        </section>
        {conflicts && conflicts.length > 0 && (
          <MainChanged
            conflicts={conflicts}
            anchor={f.anchor}
            trunk={f.trunk}
          />
        )}
      </div>
      {detail.cut && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line-default px-6 py-4 max-sm:px-4 @5xl:col-span-2">
          <p className="min-w-0 flex-1 type-small-13 text-tertiary">
            GitHub lists no more than 250 commits and 300 files of a comparison.
          </p>
          <Button href={compareOnGitHub(github, f.trunk, f.name)} trailing={ArrowUpRight}>
            See the changes on GitHub
          </Button>
        </div>
      )}
    </div>
  );
}

function MainChanged({
  conflicts,
  anchor,
  trunk,
}: {
  conflicts: readonly GitConflict[];
  anchor: number;
  trunk: string;
}): ReactNode {
  const shown = conflicts.slice(0, CONFLICTS_SHOWN);
  return (
    <section
      aria-label="Changed on the trunk since"
      className="flex min-w-0 flex-col border-t border-line-default"
    >
      <div className="px-6 pt-6 pb-4 max-sm:px-4">
        <PaneHeader
          title={`${trunk} changed ${many(conflicts.length, "of these files", "of these files")} since it left`}
          note="Where the two meet, one has to give."
        />
      </div>
      <ul>
        {shown.map((c) => (
          <li
            key={c.path}
            title={c.path}
            className="flex min-h-10 items-center gap-2 border-t border-line-subtle px-6 max-sm:px-4"
          >
            <EntityLink
              to={to.file(c.path)}
              className="min-w-0 shrink-0 max-w-[55%] truncate type-body-14 text-primary no-underline hover:underline"
            >
              {fileName(c.path)}
            </EntityLink>
            <span className="min-w-0 flex-1 truncate type-small-13 text-tertiary">
              {many(c.commits, "commit", "commits")}, the last {since(c.last, anchor)}
              {c.name ? ` by ${c.name}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a branch's address says when the list has no such branch. */
export function NoBranch({ name, onBranches }: { name: string; onBranches: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4 px-6 py-7 max-sm:px-4">
      <PaneHeader
        lead
        title={`No branch named ${name}`}
        note="It may have been merged and deleted since the last read."
      />
      <Button onClick={onBranches}>Every branch</Button>
    </div>
  );
}
