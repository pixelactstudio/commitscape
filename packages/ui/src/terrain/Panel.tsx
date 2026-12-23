import type { ReactNode } from "react";
import { XClose } from "@untitledui/icons";
import type { FolderFacts, FileFacts as ServerFileFacts, Params } from "@commitscape/data";
import { useLazyData } from "../data";
import { Button } from "../ds/Button";
import { Fact } from "../ds/Fact";
import { IconButton } from "../ds/IconButton";
import { Key } from "../ds/Key";
import { Person } from "../ds/Person";
import { grouped } from "../format";
import { Bars } from "./Bars";
import type { FileFacts, Ground, Left, Stretch } from "./engine";
import { fullDate, splitPath } from "./words";

const SECTION = "flex flex-col gap-3 border-t border-line-default px-6 pt-[18px] pb-5";

/** The head of the panel: the place a thing stands in, its name, a sentence about it and what can be done with it. */
function Head({
  where,
  name,
  sentence,
  actions,
  onClose,
}: {
  where: string;
  name: string;
  sentence: ReactNode;
  actions: ReactNode;
  onClose: () => void;
}) {
  return (
    <>
      <div className="flex h-13 shrink-0 items-center pt-2 pr-3 pl-6">
        <span className="min-w-0 flex-1 truncate type-body-14 text-secondary">{where}</span>
        <IconButton icon={XClose} label="Close" size="xs" onClick={onClose} />
      </div>
      <div className="flex flex-col gap-3.5 px-6 pb-5">
        <div className="flex flex-col gap-1">
          <h2 className="truncate type-title-28 text-primary">{name}</h2>
          <p className="type-body-14 text-secondary">{sentence}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
    </>
  );
}

type People = Ground["people"];

function personOf(people: People, p: number, you: number) {
  return {
    name: people.names[p] ?? "Somebody",
    login: people.logins[p] ?? null,
    who: p === you ? ("you" as const) : ("somebody" as const),
  };
}

const nameOf = (people: People, p: number, you: number) =>
  p === you ? "you" : (people.names[p] ?? "somebody");

function Owners({
  title,
  rows,
  rest,
  empty = "Nobody changed it in this Window.",
  people,
  you,
}: {
  title: string;
  rows: readonly { person: number; commits: number }[];
  rest: string | null;
  empty?: string;
  people: People;
  you: number;
}) {
  return (
    <section className={SECTION}>
      <h3 className="type-heading-16 text-primary">{title}</h3>
      {rows.length === 0 ? (
        <p className="type-body-14 text-secondary">{empty}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((r) => (
            <div key={r.person} className="flex items-center gap-2">
              <Person {...personOf(people, r.person, you)} size={20} className="min-w-0 flex-1" />
              <span className="type-body-14 text-secondary">{grouped(r.commits)}</span>
            </div>
          ))}
          {rest && <p className="type-small-13 text-tertiary">{rest}</p>}
        </div>
      )}
    </section>
  );
}

function Share({ path, share, onOpen }: { path: string; share: number; onOpen: () => void }) {
  const [folder, name] = splitPath(path.split("/").slice(-3).join("/"));
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex cursor-pointer flex-col gap-[5px] rounded-sm text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="flex w-full items-center gap-2">
        <span className="min-w-0 flex-1 truncate type-body-14">
          <span className="text-tertiary">{folder}</span>
          <span className="text-primary">{name}</span>
        </span>
        <span className="type-body-14 text-secondary">{Math.round(share * 100)}%</span>
      </span>
      <span className="relative h-1 w-full rounded-[2px] bg-data-track">
        <span
          className="absolute inset-y-0 left-0 rounded-[2px] bg-data-amount-4"
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </span>
    </button>
  );
}

/** Where a file stands among the others by its commits in the Window. */
export function changedWords(
  commits: number,
  more: number,
  standing: number,
  span: string,
): string {
  if (commits === 0) return `Not changed ${span}.`;
  if (more === 0) return "Changed more than any other file.";
  if (more < 10) return `Only ${more === 1 ? "one file" : `${more} files`} changed more often.`;
  const fewer = Math.max(0, standing - more - 1);
  return `Changed more often than ${Math.round((fewer * 100) / Math.max(1, standing))}% of the files.`;
}

/** Everything about one file: its commits in the Window, who made them, its fixes, lines and first commit, and the files that change with it. */
export function FilePanel({
  facts,
  people,
  you,
  span,
  sentence,
  asked,
  readerId,
  onClose,
  onOpen,
  onHistory,
  onFile,
}: {
  facts: FileFacts;
  people: People;
  you: number;
  span: string;
  sentence: string;
  asked: Params;
  readerId: number | null;
  onClose: () => void;
  onOpen: (path: string) => void;
  onHistory: (path: string) => void;
  onFile: (rank: number) => void;
}) {
  const server = useLazyData<ServerFileFacts>(facts.alive ? "/api/file/facts" : null, {
    ...asked,
    path: facts.path,
    id: readerId ?? undefined,
  }).data;
  const [folder, name] = splitPath(facts.path);
  const mine = facts.mine;
  const holder = facts.holder;
  const ownerTitle =
    holder < 0
      ? "Nobody is its main owner"
      : holder === you
        ? "You are its main owner"
        : `${people.names[holder] ?? "Somebody"} is its main owner`;
  const shown = facts.owners;
  const rest =
    facts.others.people > 0
      ? `${facts.others.people === 1 ? "One other" : `${grouped(facts.others.people)} others`} made ${grouped(facts.others.commits)} ${facts.others.commits === 1 ? "commit" : "commits"}.`
      : null;
  const fixes =
    server && server.commits > 0
      ? {
          value: `${grouped(server.fixes)} of ${grouped(server.commits)}`,
          detail: `${Math.round((server.fixes * 100) / server.commits)}%. The repository: ${server.repo_commits ? Math.round((server.repo_fixes * 100) / server.repo_commits) : 0}%`,
        }
      : null;
  return (
    <div className="flex flex-col">
      <Head
        where={folder || "/"}
        name={name}
        sentence={
          facts.alive ? sentence : "This file was deleted. It stands as a shoal where it was."
        }
        onClose={onClose}
        actions={
          <>
            {facts.alive && (
              <Button variant="primary" onClick={() => onOpen(facts.path)}>
                Open the file
              </Button>
            )}
            <Button onClick={() => onHistory(facts.path)}>Its history</Button>
          </>
        }
      />
      <section className={SECTION}>
        <h3 className="type-heading-16 text-primary">
          {grouped(facts.commits)} {facts.commits === 1 ? "commit" : "commits"} {span}
        </h3>
        <Bars
          counts={facts.counts}
          yours={facts.yours}
          label={`Commits a ${facts.periods.step}${mine > 0 ? `, yours at the foot of each bar` : ""}`}
        />
        <div className="flex items-center gap-4">
          <Key tone="amount">Everybody</Key>
          {you >= 0 && mine > 0 && (
            <Key tone="you">You, {Math.round((mine * 100) / Math.max(1, facts.commits))}%</Key>
          )}
        </div>
      </section>
      <Owners title={ownerTitle} rows={shown} rest={rest} people={people} you={you} />
      <section className={SECTION}>
        <dl className="flex flex-col gap-3">
          {fixes && <Fact name="Fixes" value={fixes.value} detail={fixes.detail} />}
          <Fact
            name="Lines"
            value={grouped(facts.lines)}
            detail={
              facts.longer === 0
                ? "The longest file"
                : `${grouped(facts.longer)} ${facts.longer === 1 ? "file is" : "files are"} longer`
            }
          />
          {facts.first && (
            <Fact
              name="First commit"
              value={fullDate(facts.first.time)}
              detail={
                facts.first.person >= 0
                  ? `By ${facts.first.person === you ? "you" : (people.names[facts.first.person] ?? "somebody")}`
                  : undefined
              }
            />
          )}
        </dl>
      </section>
      {facts.coupled.length > 0 && (
        <section className={SECTION}>
          <h3 className="type-heading-16 text-primary">It changes with</h3>
          <div className="flex flex-col gap-3">
            {facts.coupled.map((c) => (
              <Share key={c.path} path={c.path} share={c.share} onOpen={() => onFile(c.rank)} />
            ))}
            <p className="type-small-13 text-tertiary">Of its commits. The threads on the map.</p>
          </div>
        </section>
      )}
    </div>
  );
}

function agoWords(then: number, now: number): string {
  const days = Math.max(0, Math.round((now - then) / 86_400));
  if (days < 2) return "a day ago";
  if (days < 45) return `${days} days ago`;
  if (days < 730) return `${Math.round(days / 30.44)} months ago`;
  return `${Math.round(days / 365.25)} years ago`;
}

function FileRow({
  path,
  under,
  lines,
  most,
  onOpen,
}: {
  path: string;
  under: string;
  lines: number;
  most: number;
  onOpen: () => void;
}) {
  const [folder, name] = splitPath(path.startsWith(under) ? path.slice(under.length) : path);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex cursor-pointer flex-col gap-[5px] rounded-sm text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="flex w-full items-center gap-2">
        <span className="min-w-0 flex-1 truncate type-body-14">
          <span className="text-tertiary">{folder}</span>
          <span className="text-primary">{name}</span>
        </span>
        <span className="type-body-14 text-secondary">{grouped(lines)}</span>
      </span>
      <span className="relative h-1 w-full rounded-[2px] bg-data-track">
        <span
          className="absolute inset-y-0 left-0 rounded-[2px] bg-data-amount-4"
          style={{ width: `${Math.min(100, (lines * 100) / Math.max(1, most))}%` }}
        />
      </span>
    </button>
  );
}

/** Everything about one folder, an island or a part of one: its commits in the Window, who holds its files, its lines, and its busiest file. When most of it belongs to somebody who has gone, what changed since they left and who knows it now. */
export function PlacePanel({
  path,
  parent,
  stretch,
  parentLines,
  parentName,
  busiestPath,
  gone,
  left,
  now,
  people,
  you,
  span,
  asked,
  readerId,
  onClose,
  onOpenFolder,
  onHistory,
  onFile,
}: {
  path: string;
  parent: string | null;
  stretch: Stretch;
  parentLines: number | null;
  parentName: string;
  busiestPath: string | null;
  gone: { person: number; files: number } | null;
  left: Left | null;
  now: number;
  people: People;
  you: number;
  span: string;
  asked: Params;
  readerId: number | null;
  onClose: () => void;
  onOpenFolder: (path: string) => void;
  onHistory: (path: string) => void;
  onFile: (rank: number) => void;
}) {
  const server = useLazyData<FolderFacts>("/api/folder", {
    ...asked,
    path: `${path}/`,
    id: readerId ?? undefined,
  }).data;
  const [where, name] = splitPath(path);
  const top = stretch.holders[0];
  const sentence = gone
    ? `${grouped(gone.files)} of its ${grouped(stretch.files)} files belong to ${nameOf(people, gone.person, you)}, who has gone.`
    : top
      ? `${grouped(stretch.files)} files. ${top.person === you ? "You hold" : `${people.names[top.person] ?? "Somebody"} holds`} ${grouped(top.files)} of them.`
      : `${grouped(stretch.files)} files.`;
  const holders = stretch.holders.slice(0, 3);
  const others = stretch.holders.slice(3);
  const fixes =
    server && server.commits > 0
      ? {
          value: `${grouped(server.fixes)} of ${grouped(server.commits)}`,
          detail: `${Math.round((server.fixes * 100) / server.commits)}%. The repository: ${server.repo_commits ? Math.round((server.repo_fixes * 100) / server.repo_commits) : 0}%`,
        }
      : null;
  const lines = (
    <Fact
      name="Lines"
      value={grouped(stretch.lines)}
      detail={
        parentLines
          ? `${Math.round((stretch.lines * 100) / Math.max(1, parentLines))}% of ${parentName}`
          : undefined
      }
    />
  );
  const shownLeft = gone && left ? left : null;
  const commitsHead = shownLeft?.last
    ? `${grouped(shownLeft.commits)} ${shownLeft.commits === 1 ? "commit" : "commits"} since then`
    : `${grouped(stretch.commits)} ${stretch.commits === 1 ? "commit" : "commits"} ${span}`;
  const mine = shownLeft ? shownLeft.mine : 0;
  return (
    <div className="flex flex-col">
      <Head
        where={where || (parent ? `${parent}/` : "/")}
        name={name || path}
        sentence={sentence}
        onClose={onClose}
        actions={
          <>
            <Button variant="primary" onClick={() => onOpenFolder(path)}>
              Open the folder
            </Button>
            <Button onClick={() => onHistory(path)}>Its history</Button>
          </>
        }
      />
      <section className={SECTION}>
        <h3 className="type-heading-16 text-primary">{commitsHead}</h3>
        {shownLeft?.last ? (
          <Bars
            counts={shownLeft.counts}
            yours={shownLeft.yours}
            label={`Commits a ${shownLeft.periods.step} since the last of ${nameOf(people, shownLeft.person, you)}`}
          />
        ) : (
          <Bars counts={stretch.counts} yours={null} label={`Commits a ${stretch.periods.step}`} />
        )}
        {shownLeft?.last && (
          <div className="flex items-center gap-4">
            <Key tone="amount">Everybody</Key>
            {you >= 0 && mine > 0 && <Key tone="you">You, {grouped(mine)}</Key>}
          </div>
        )}
      </section>
      {shownLeft ? (
        <Owners
          title="Who knows it next"
          rows={shownLeft.next}
          rest={
            shownLeft.others.people > 0
              ? `${shownLeft.others.people === 1 ? "1 other" : `${grouped(shownLeft.others.people)} others`} made ${grouped(shownLeft.others.commits)} ${shownLeft.others.commits === 1 ? "commit" : "commits"}.`
              : null
          }
          empty="Nobody has changed it since."
          people={people}
          you={you}
        />
      ) : (
        <section className={SECTION}>
          <h3 className="type-heading-16 text-primary">Who holds its files</h3>
          {holders.length === 0 ? (
            <p className="type-body-14 text-secondary">No file here has a main owner.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {holders.map((h) => (
                <div key={h.person} className="flex items-center gap-2">
                  <Person
                    {...personOf(people, h.person, you)}
                    size={20}
                    className="min-w-0 flex-1"
                  />
                  <span className="type-body-14 text-secondary">{grouped(h.files)}</span>
                </div>
              ))}
              {others.length > 0 && (
                <p className="type-small-13 text-tertiary">
                  {others.length === 1
                    ? "One other holds"
                    : `${grouped(others.length)} others hold`}{" "}
                  {grouped(others.reduce((t, o) => t + o.files, 0))}.
                </p>
              )}
            </div>
          )}
        </section>
      )}
      <section className={SECTION}>
        <dl className="flex flex-col gap-3">
          {shownLeft?.last && (
            <Fact
              name="Last commit"
              value={fullDate(shownLeft.last.time)}
              detail={`By ${nameOf(people, shownLeft.person, you)}, ${agoWords(shownLeft.last.time, now)}`}
            />
          )}
          {lines}
          {!shownLeft && <Fact name="Files" value={grouped(stretch.files)} />}
          {fixes && <Fact name="Fixes" value={fixes.value} detail={fixes.detail} />}
          {!shownLeft && stretch.busiest && busiestPath && (
            <div className="flex items-start gap-3">
              <dt className="w-24 shrink-0 type-body-14 text-secondary">Busiest file</dt>
              <dd className="flex min-w-0 flex-1 flex-col">
                <button
                  type="button"
                  onClick={() => onFile(stretch.busiest!.rank)}
                  className="cursor-pointer truncate text-left type-body-14 text-primary underline decoration-line-strong underline-offset-2 outline-none hov:decoration-primary focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {splitPath(busiestPath)[1]}
                </button>
                <span className="type-small-13 text-tertiary">
                  {grouped(stretch.busiest.commits)}{" "}
                  {stretch.busiest.commits === 1 ? "commit" : "commits"}
                </span>
              </dd>
            </div>
          )}
        </dl>
      </section>
      {shownLeft && shownLeft.longest.length > 0 && (
        <section className={SECTION}>
          <h3 className="type-heading-16 text-primary">The longest files they leave</h3>
          <div className="flex flex-col gap-3">
            {shownLeft.longest.map((f) => (
              <FileRow
                key={f.path}
                path={f.path}
                under={where}
                lines={f.lines}
                most={shownLeft.longest[0]?.lines ?? 1}
                onOpen={() => onFile(f.rank)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
