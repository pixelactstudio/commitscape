import { useState, type ReactNode } from "react";
import { ChevronRight, Copy01, Lock01 } from "@untitledui/icons";
import type { ProjectUse } from "@commitscape/data";
import {
  Avatar,
  Button,
  cx,
  NotReadYet,
  Person,
  RepositoryTile,
  rowRing,
  SkeletonRow,
} from "../ds";
import { Stretch } from "../ds/Stretch";
import { Estate } from "../drawings";
import { spelled } from "../compare/model";
import { grouped } from "../format";
import {
  askShort,
  askWords,
  decideTitle,
  decideWords,
  grouping,
  headline,
  oneNote,
  oneTitle,
  question,
  RULE,
  severalTitle,
  since,
  type Grouped,
  type OrgData,
  type OrgProject,
} from "./model";

export type OrgViewProps = {
  data: OrgData;
  /** Which projects use another of them; null until read, or when it could not be. */
  use?: ProjectUse | null;
  /** Names link to their pages, which a Shared bundle has not. */
  linked?: boolean;
  onCopy?: (text: string) => void;
  onRead?: (project: OrgProject) => void;
  onReadAll?: () => void;
  readingAll?: boolean;
  onOpen?: (project: OrgProject) => void;
  /** Stands under the page: what the list leaves out. */
  foot?: ReactNode;
};

const SHOWN = 8;
const PHONE_SHOWN = 5;
const CARDS = 3;

const title = (p: OrgProject) => p.says || p.name;

const size = (p: OrgProject) =>
  p.lines === null
    ? "lines not counted"
    : `${grouped(p.lines)} ${p.lines === 1 ? "line" : "lines"}`;

function Amounts({ groups }: { groups: Grouped }) {
  const parts = [
    {
      n: groups.nobody.length,
      words:
        groups.nobody.length === 1 ? "with nobody. It lies flat" : "with nobody. They lie flat",
      short: "with nobody, flat",
      bar: "bg-status-act h-1.5",
      square: "bg-status-act",
    },
    {
      n: groups.one.length,
      words: "with one person each",
      short: "with one",
      bar: "bg-data-quiet h-4",
      square: "bg-data-quiet",
    },
    {
      n: groups.several.length,
      words: "with two people or more",
      short: "with more",
      bar: "bg-data-amount-5 h-4",
      square: "bg-data-amount-5",
    },
  ].filter((p) => p.n > 0);
  if (!parts.length) return null;
  return (
    <>
      <ul
        className="grid gap-x-0.75 max-sm:hidden"
        style={{ gridTemplateColumns: parts.map((p) => `minmax(7rem, ${p.n}fr)`).join(" ") }}
      >
        {parts.map((p) => (
          <li key={p.words} className="flex min-w-0 flex-col gap-2">
            <span aria-hidden className="flex h-4 items-end">
              <span className={cx("w-full rounded-xs", p.bar)} />
            </span>
            <span className="flex flex-col">
              <span className="type-body-14-medium text-primary tabular-nums">{grouped(p.n)}</span>
              <span className="type-small-13 text-secondary">{p.words}</span>
            </span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 sm:hidden">
        {parts.map((p) => (
          <li key={p.words} className="flex items-center gap-2 type-body-14 text-secondary">
            <span aria-hidden className={cx("size-3 rounded-[2px]", p.square)} />
            {grouped(p.n)} {p.short}
          </li>
        ))}
      </ul>
    </>
  );
}

function Island({
  data,
  groups,
  onOpen,
}: {
  data: OrgData;
  groups: Grouped;
  onOpen?: (project: OrgProject) => void;
}) {
  const read = [...groups.nobody, ...groups.one, ...groups.several].filter((p) => p.lines !== null);
  if (!read.length) return null;
  const projects = read.map((p) => ({
    name: p.name,
    lines: p.lines!,
    changes: p.commits ?? 0,
    owners: (p.keepers ?? []).map((k) => k.name),
  }));
  const columns = read.reduce((n, p) => n + Math.max(1, Math.round(p.lines! / 1_000)), 0);
  const tall = (least: number, most: number) => Math.round(Math.min(most, least + columns / 2));
  const open = onOpen
    ? (name: string) => {
        const found = read.find((p) => p.name === name);
        if (found) onOpen(found);
      }
    : undefined;
  const label = `${data.owner}’s projects as islands: flat where nobody looks after them`;
  return (
    <>
      <div className="max-sm:hidden">
        <Estate
          projects={projects}
          height={tall(220, 540)}
          width={1150}
          label={label}
          onSelect={open}
        />
      </div>
      <div className="sm:hidden">
        <Estate
          projects={projects}
          height={tall(160, 420)}
          width={358}
          onlyNobody
          label={label}
          onSelect={open}
        />
      </div>
    </>
  );
}

function ProjectName({ p, className }: { p: OrgProject; className: string }) {
  if (!p.href) return <span className={className}>{title(p)}</span>;
  return (
    <Stretch href={p.href} className={className}>
      {title(p)}
    </Stretch>
  );
}

function Decide({
  data,
  use,
  projects,
  linked,
  onCopy,
}: {
  data: OrgData;
  use: ProjectUse | null;
  projects: OrgProject[];
  linked: boolean;
  onCopy?: (text: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? projects : projects.slice(0, CARDS);
  return (
    <section aria-labelledby="org-decide" className="border-b border-line-default">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-6 py-6 max-sm:px-4 max-sm:pb-2">
        <h3 id="org-decide" className="type-heading-16 text-primary max-sm:type-heading-20">
          {decideTitle(projects.length)}
        </h3>
        <p className="type-body-14 text-secondary">
          Give {projects.length === 1 ? "it" : "each"} a name, or archive it on GitHub.
          <span className="max-sm:hidden">
            {" "}
            Then everything stays as it is, and nobody can change it.
          </span>
        </p>
      </header>
      <ul className="grid border-line-default sm:border-t lg:grid-cols-3 [&>li]:border-line-default [&>li+li]:border-t lg:[&>li]:border-r lg:[&>li:nth-child(3n)]:border-r-0 lg:[&>li:nth-child(-n+3)]:border-t-0">
        {shown.map((p) => (
          <li key={p.id} className="flex min-w-0 gap-3 p-6 max-sm:px-4 max-sm:py-4 sm:flex-col">
            <div className="flex min-w-0 gap-3">
              <RepositoryTile weeks={p.weeks} size={28} />
              <div className="flex min-w-0 flex-col max-sm:hidden">
                <p className="truncate type-heading-16 text-primary">{title(p)}</p>
                <p className="truncate type-small-13 text-secondary">
                  {p.says ? `${p.name}, ` : ""}
                  {size(p)}
                </p>
              </div>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="sm:hidden">
                <p className="type-body-14-medium text-primary">{title(p)}</p>
                <p className="type-body-14 text-secondary">
                  {p.says ? `${p.name}, ` : ""}
                  {size(p)}
                </p>
              </div>
              <p className="type-body-14 text-primary">{decideWords(p, data.at, use)}</p>
              <div className="flex items-center gap-2.5">
                {p.ask && <Avatar login={p.ask.login} name={p.ask.name} size={24} />}
                <p className="min-w-0 flex-1 type-small-13 text-secondary max-sm:type-body-14">
                  <span className="max-sm:hidden">{askWords(p.ask)}</span>
                  <span className="sm:hidden">{askShort(p.ask)}</span>
                </p>
                {onCopy && (
                  <span className="-mr-4 sm:hidden">
                    <Button variant="tertiary" size="lg" onClick={() => onCopy(question(p))}>
                      Copy a question
                    </Button>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 max-sm:hidden">
                {onCopy && (
                  <Button size="xs" icon={Copy01} onClick={() => onCopy(question(p))}>
                    Copy a question
                  </Button>
                )}
                {linked && (
                  <Button
                    variant="tertiary"
                    size="xs"
                    href={p.href ?? `https://github.com/${p.owner}/${p.name}`}
                  >
                    Open it
                  </Button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {projects.length > CARDS && (
        <div className="border-t border-line-default px-6 py-3 max-sm:px-4">
          <Button variant="tertiary" trailing={ChevronRight} onClick={() => setAll(!all)}>
            {all ? "Show the first three" : `Show the other ${grouped(projects.length - CARDS)}`}
          </Button>
        </div>
      )}
    </section>
  );
}

function Stack({ p }: { p: OrgProject }) {
  const keepers = p.keepers ?? [];
  const shown = keepers.slice(0, 4);
  return (
    <span className="flex w-27 shrink-0 items-center justify-end">
      <span className="sr-only">{keepers.map((k) => k.name).join(", ")}</span>
      {shown.map((k, i) => (
        <Avatar
          key={k.name}
          login={k.login}
          name={k.name}
          size={24}
          className={cx("ring-2 ring-surface-sheet", i > 0 && "-ml-1")}
        />
      ))}
      {keepers.length > shown.length && (
        <span aria-hidden className="pl-1 type-small-13 text-secondary max-sm:type-body-14">
          +{grouped(keepers.length - shown.length)}
        </span>
      )}
    </span>
  );
}

function List({
  id,
  heading,
  note,
  projects,
  data,
  linked,
  phoneShut,
}: {
  id: string;
  heading: string;
  note: string;
  projects: OrgProject[];
  data: OrgData;
  linked: boolean;
  /** Shows no row on a phone until asked. */
  phoneShut?: boolean;
}) {
  const [all, setAll] = useState(false);
  const phoneCount = phoneShut ? 0 : PHONE_SHOWN;
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col p-6 max-sm:p-4">
      <h3 id={id} className="type-heading-16 text-primary max-sm:type-heading-20">
        {heading}
      </h3>
      <p className="pb-4 type-body-14 text-secondary">{note}</p>
      <ul>
        {projects.map((p, i) => {
          const keeper = p.keepers?.[0];
          const when = p.lastCommit === null ? "Never" : since(data.at, p.lastCommit);
          return (
            <li
              key={p.id}
              className={cx(
                "relative flex h-14.5 items-center gap-3 border-t border-line-subtle max-sm:h-auto max-sm:min-h-18 max-sm:py-2.5",
                rowRing,
                !all && i >= SHOWN && "sm:hidden",
                !all && i >= phoneCount && "max-sm:hidden",
              )}
            >
              <RepositoryTile weeks={p.weeks} size={28} />
              <div className="flex min-w-0 flex-1 flex-col">
                <ProjectName p={p} className="truncate type-body-14 text-primary" />
                <span
                  className={cx(
                    "truncate type-small-13 text-tertiary max-sm:type-body-14",
                    !p.says && "sm:hidden",
                  )}
                >
                  {p.says && <span>{p.name}</span>}
                  <span className="sm:hidden">
                    {p.says ? ", " : ""}
                    {when.toLowerCase()}
                  </span>
                </span>
              </div>
              {p.keepers?.length === 1 && keeper ? (
                <>
                  <span className="relative z-10 w-44 shrink-0 max-sm:hidden">
                    <Person
                      name={keeper.name}
                      login={keeper.login}
                      href={linked && keeper.login ? `/u/${keeper.login}` : undefined}
                    />
                  </span>
                  <Avatar login={keeper.login} name={keeper.name} size={28} className="sm:hidden" />
                </>
              ) : (
                <Stack p={p} />
              )}
              <span className="w-23 shrink-0 text-right type-small-13 whitespace-nowrap text-tertiary max-sm:hidden">
                {when}
              </span>
            </li>
          );
        })}
      </ul>
      {projects.length > SHOWN && (
        <div className="pt-2 max-sm:hidden">
          <Button variant="tertiary" trailing={ChevronRight} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show the other ${grouped(projects.length - SHOWN)}`}
          </Button>
        </div>
      )}
      {projects.length > phoneCount && !all && (
        <div className={cx("pt-2 sm:hidden", phoneShut ? "-ml-4" : "pl-6")}>
          <Button variant="tertiary" size="lg" trailing={ChevronRight} onClick={() => setAll(true)}>
            {phoneShut ? "Show them" : `The other ${spelled(projects.length - phoneCount)}`}
          </Button>
        </div>
      )}
    </section>
  );
}

function Unread({
  projects,
  onRead,
  onReadAll,
  readingAll,
}: {
  projects: OrgProject[];
  onRead?: (project: OrgProject) => void;
  onReadAll?: () => void;
  readingAll?: boolean;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? projects : projects.slice(0, SHOWN);
  return (
    <section
      aria-labelledby="org-unread"
      className="flex flex-col border-t border-line-default p-6 max-sm:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
        <div className="flex min-w-0 flex-col">
          <h3 id="org-unread" className="type-heading-16 text-primary max-sm:type-heading-20">
            {grouped(projects.length)} not read yet
          </h3>
          <p className="type-body-14 text-secondary">
            Who looks after them is not known until they are read, so they are not counted above.
          </p>
        </div>
        {onReadAll && projects.some((p) => !p.reading) && (
          <Button onClick={onReadAll} loading={readingAll}>
            Read them all
          </Button>
        )}
      </div>
      <ul>
        {shown.map((p) => (
          <li
            key={p.id}
            className="flex min-h-14.5 items-center gap-3 border-t border-line-subtle py-2"
          >
            <RepositoryTile weeks={null} size={28} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate type-body-14 text-primary">{title(p)}</span>
              {(p.private || p.says) && (
                <span className="flex items-center gap-1 truncate type-small-13 text-tertiary max-sm:type-body-14">
                  {p.private && <Lock01 size={12} aria-hidden />}
                  <span>{p.says ? p.name : "Private"}</span>
                  {p.private && p.says && <span className="sr-only">, private</span>}
                </span>
              )}
            </div>
            {p.reading ? (
              <span
                role="status"
                className="shrink-0 type-small-13 text-secondary max-sm:type-body-14"
              >
                Being read…
              </span>
            ) : onRead ? (
              <Button variant="tertiary" onClick={() => onRead(p)}>
                Read it
              </Button>
            ) : (
              <span className="shrink-0 type-small-13 text-tertiary max-sm:type-body-14">
                Not built
              </span>
            )}
          </li>
        ))}
      </ul>
      {projects.length > SHOWN && (
        <div className="pt-2">
          <Button variant="tertiary" trailing={ChevronRight} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show the other ${grouped(projects.length - SHOWN)}`}
          </Button>
        </div>
      )}
    </section>
  );
}

/** An account's projects and whether somebody looks after each: those with nobody and whom to ask, the ones on one person, the rest, and those not read. */
export function OrgView({
  data,
  use = null,
  linked = true,
  onCopy,
  onRead,
  onReadAll,
  readingAll,
  onOpen,
  foot,
}: OrgViewProps) {
  const groups = grouping(data.projects);
  const lists = [
    groups.one.length > 0 && (
      <List
        key="one"
        id="org-one"
        heading={oneTitle(groups.one.length)}
        note={oneNote(groups.one)}
        projects={groups.one}
        data={data}
        linked={linked}
      />
    ),
    groups.several.length > 0 && (
      <List
        key="several"
        id="org-several"
        heading={severalTitle(groups.several.length)}
        note="One of them can be away, and somebody still knows the project."
        projects={groups.several}
        data={data}
        linked={linked}
        phoneShut
      />
    ),
  ].filter(Boolean);
  return (
    <div className="flex w-full min-w-0 flex-col">
      <section
        aria-labelledby="org-finding"
        className="flex flex-col gap-6 border-b border-line-default px-6 pt-7 pb-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="org-finding" className="type-title-28 text-balance text-primary">
            {headline(data.owner, groups)}
          </h2>
          <p className="type-body-14 text-secondary">{RULE}</p>
        </div>
        <div className="max-sm:order-last">
          <Amounts groups={groups} />
        </div>
        <Island data={data} groups={groups} onOpen={onOpen} />
        {groups.nobody.length + groups.one.length + groups.several.length > 0 && (
          <p className="type-small-13 text-tertiary max-sm:hidden">
            An island is a project. It is as large as its code, one column for every 1,000 lines,
            and taller where the code was changed more often in 12 months. Whatever somebody looks
            after stands up from the page, what nobody looks after lies flat on it.
          </p>
        )}
      </section>
      {groups.nobody.length > 0 && (
        <Decide data={data} use={use} projects={groups.nobody} linked={linked} onCopy={onCopy} />
      )}
      {lists.length > 0 && (
        <div
          className={cx(
            "grid border-line-default",
            lists.length > 1 && "lg:grid-cols-2 lg:divide-x divide-line-default max-lg:divide-y",
          )}
        >
          {lists}
        </div>
      )}
      {groups.unread.length > 0 && (
        <Unread
          projects={groups.unread}
          onRead={onRead}
          onReadAll={onReadAll}
          readingAll={readingAll}
        />
      )}
      {(groups.archived.length > 0 || foot) && (
        <div className="flex flex-col gap-1 border-t border-line-default px-6 py-4 type-small-13 text-tertiary max-sm:px-4 max-sm:type-body-14">
          {groups.archived.length > 0 && (
            <p>
              {groups.archived.length > SHOWN ? (
                `${grouped(groups.archived.length)} archived projects are left out.`
              ) : (
                <>
                  Left out, archived:{" "}
                  {groups.archived.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ", "}
                      <span>{p.name}</span>
                    </span>
                  ))}
                </>
              )}
            </p>
          )}
          {foot}
        </div>
      )}
    </div>
  );
}

/** An organisation still coming: the shape of its page, with no words that could turn out wrong. */
export function OrgLoading() {
  const bar = "block rounded-[3px] bg-data-track";
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className="flex w-full flex-col">
      <div className="flex flex-col gap-6 border-b border-line-default px-6 pt-8 pb-6 max-sm:px-4">
        <div className="flex flex-col gap-2.5">
          <span className={cx(bar, "h-6 w-120 max-w-full")} />
          <span className={cx(bar, "h-3 w-100 max-w-[80%]")} />
        </div>
        <span className={cx(bar, "h-4 w-full")} />
        <NotReadYet shape="land" className="h-110 max-sm:h-100" />
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <SkeletonRow key={i} shape="two" />
      ))}
    </div>
  );
}
