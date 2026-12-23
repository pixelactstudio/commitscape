import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Copy01 } from "@untitledui/icons";
import type { ProjectUse } from "@commitscape/data";
import { Avatar, Button, cx, NotReadYet, WaitingPane } from "../ds";
import { grouped } from "../format";
import { ActivityPane, LanguagesPane, LookersPane } from "./OrgPanes";
import { leftWords, OrgLand, sharedWords, useLand } from "./OrgLand";
import { OrgNeeds, OrgReading, OrgStopped } from "./OrgReading";
import { OrgTable } from "./OrgTable";
import {
  activity,
  askShort,
  botWords,
  askWords,
  decideTitle,
  decideWords,
  grouping,
  headline,
  languagesOf,
  lookers,
  needs,
  question,
  readsOf,
  RULE,
  sizeWords,
  type Grouped,
  type OrgData,
  type OrgProject,
  type Show,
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
  /** The projects the last "read" asked for, so the page can say how many are done. */
  batch?: readonly string[];
  onOpen?: (project: OrgProject) => void;
  /** Stands under the page: what the list leaves out. */
  foot?: ReactNode;
};

const CARDS = 3;

const title = (p: OrgProject) => p.says || p.name;

const size = (p: OrgProject) =>
  p.lines !== null
    ? `${grouped(p.lines)} ${p.lines === 1 ? "line" : "lines"}`
    : p.sizeKb !== null
      ? sizeWords(p.sizeKb)
      : "size not known";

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
  const bots = botWords(groups);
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
      {bots && <p className="type-small-13 text-secondary max-sm:type-body-14">{bots}</p>}
    </>
  );
}

function Island({ data, onOpen }: { data: OrgData; onOpen?: (project: OrgProject) => void }) {
  const land = useLand(data.projects);
  const { shown, left } = land;
  if (!shown.length) return null;
  const open = onOpen
    ? (name: string) => {
        const found = data.projects.find((p) => p.name === name);
        if (found) onOpen(found);
      }
    : undefined;
  const label = `${data.owner}’s projects as islands: flat where nobody looks after them`;
  const rest = [sharedWords(land), leftWords(left)].filter(Boolean).join(" ");
  return (
    <>
      <div className="max-sm:hidden">
        <OrgLand
          id={`org ${data.owner}`}
          projects={shown}
          height={Math.min(560, 380 + shown.length * 5)}
          className="-mx-6"
          label={label}
          bare={land.shared !== null}
          onSelect={open}
        />
      </div>
      <div className="sm:hidden">
        <OrgLand
          id={`org ${data.owner}`}
          projects={shown}
          height={Math.min(420, 260 + shown.length * 5)}
          className="-mx-4"
          label={label}
          bare={land.shared !== null}
          close
          onSelect={open}
        />
      </div>
      <p className="type-small-13 text-tertiary max-sm:type-body-14">
        An island is a project: larger when it is larger on GitHub, higher when it changed more in
        12 months. What somebody looks after stands, what nobody looks after lies flat. {rest}
      </p>
    </>
  );
}

function Decide({
  data,
  use,
  projects,
  linked,
  onCopy,
  onAll,
}: {
  data: OrgData;
  use: ProjectUse | null;
  projects: OrgProject[];
  linked: boolean;
  onCopy?: (text: string) => void;
  onAll: () => void;
}) {
  const shown = projects.slice(0, CARDS);
  return (
    <section aria-labelledby="org-decide" className="border-b border-line-default">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-6 py-6 max-sm:px-4 max-sm:pb-2">
        <h3 id="org-decide" className="type-heading-16 text-primary max-sm:type-heading-20">
          {decideTitle(shown.length)}
        </h3>
        <p className="type-body-14 text-secondary">
          The largest of those nobody looks after. Give {shown.length === 1 ? "it" : "each"} a name,
          or archive it on GitHub.
        </p>
      </header>
      <ul
        className={cx(
          "grid border-line-default sm:border-t [&>li]:border-line-default [&>li+li]:border-t lg:[&>li]:border-t-0 lg:[&>li]:border-r lg:[&>li:last-child]:border-r-0",
          shown.length === 1
            ? "lg:grid-cols-1"
            : shown.length === 2
              ? "lg:grid-cols-2"
              : "lg:grid-cols-3",
        )}
      >
        {shown.map((p) => (
          <li key={p.id} className="flex min-w-0 flex-col gap-3 p-6 max-sm:px-4 max-sm:py-4">
            <div className="flex min-w-0 flex-col">
              <p className="truncate type-heading-16 text-primary">{title(p)}</p>
              <p className="truncate type-small-13 text-secondary max-sm:type-body-14">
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
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onCopy && (
                <Button
                  size="xs"
                  icon={Copy01}
                  onClick={() => onCopy(question(p))}
                  className="max-sm:h-11"
                >
                  Copy a question
                </Button>
              )}
              {linked && (
                <Button
                  variant="tertiary"
                  size="xs"
                  href={p.href ?? `https://github.com/${p.owner}/${p.name}`}
                  className="max-sm:h-11"
                >
                  Open it
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {projects.length > CARDS && (
        <div className="border-t border-line-default px-6 py-3 max-sm:px-4">
          <Button
            variant="tertiary"
            trailing={ChevronRight}
            onClick={onAll}
            className="max-sm:h-11"
          >
            See all {grouped(projects.length)} in the list
          </Button>
        </div>
      )}
    </section>
  );
}

/** An account's projects and whether somebody looks after each: the finding, the land, those with nobody and whom to ask, who looks after what, the year, the languages, and the list of every project with the way to read more. */
export function OrgView({
  data,
  use = null,
  linked = true,
  onCopy,
  onRead,
  onReadAll,
  readingAll,
  batch,
  onOpen,
  foot,
}: OrgViewProps) {
  const groups = useMemo(() => grouping(data.projects), [data.projects]);
  const reads = useMemo(() => readsOf(data.projects), [data.projects]);
  const people = useMemo(() => lookers(data.projects), [data.projects]);
  const year = useMemo(() => activity(data.projects, data.at), [data.projects, data.at]);
  const spoken = useMemo(() => languagesOf(data.projects), [data.projects]);
  const [show, setShow] = useState<Show>("all");
  const needed = needs(data.app, data.owner, reads.blocked);
  const progress = useMemo(() => {
    if (!batch?.length) return null;
    const asked = new Set(batch);
    const done = data.projects.filter((p) => asked.has(p.id) && p.href).length;
    return done < batch.length ? { done, of: batch.length } : null;
  }, [batch, data.projects]);
  const seeAll = () => {
    setShow("nobody");
    document.getElementById("org-table")?.scrollIntoView({ block: "start" });
  };
  const panes = [
    people.length > 0 && <LookersPane key="people" rows={people} />,
    year.total > 0 && <ActivityPane key="year" a={year} />,
    spoken.length > 0 && <LanguagesPane key="languages" rows={spoken} />,
  ].filter(Boolean);
  return (
    <div className="flex w-full min-w-0 flex-col">
      <section
        aria-labelledby="org-finding"
        className="flex flex-col gap-6 border-b border-line-default px-6 pt-7 pb-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id="org-finding" className="type-title-28 text-balance text-primary">
            {headline(data.owner, groups, data.stopped !== null)}
          </h2>
          <p className="type-body-14 text-secondary">
            {RULE}
            {groups.unknown.length > 0 &&
              ` GitHub showed no history for ${grouped(groups.unknown.length)} more.`}
          </p>
        </div>
        <div className="max-sm:order-last">
          <Amounts groups={groups} />
        </div>
        <Island data={data} onOpen={onOpen} />
      </section>
      {data.stopped && <OrgStopped data={data} stopped={data.stopped} />}
      {groups.nobody.length > 0 && (
        <Decide
          data={data}
          use={use}
          projects={groups.nobody.filter((p) => p.ask)}
          linked={linked}
          onCopy={onCopy}
          onAll={seeAll}
        />
      )}
      {panes.length > 0 && (
        <div
          className={cx(
            "grid border-b border-line-default max-lg:divide-y lg:divide-x divide-line-default",
            panes.length === 1
              ? "lg:grid-cols-1"
              : panes.length === 2
                ? "lg:grid-cols-2"
                : "lg:grid-cols-3",
          )}
        >
          {panes}
        </div>
      )}
      {needed && <OrgNeeds needs={needed} owner={data.owner} onCopy={onCopy} />}
      <OrgTable data={data} linked={linked} show={show} onShow={setShow} onRead={onRead} />
      {(linked || reads.readable > 0) && (
        <OrgReading
          reads={reads}
          total={data.projects.length}
          batch={progress}
          onReadAll={onReadAll}
          readingAll={readingAll}
        />
      )}
      {(groups.archived.length > 0 || foot) && (
        <div className="flex flex-col gap-1 border-t border-line-default px-6 py-4 type-small-13 text-tertiary max-sm:px-4 max-sm:type-body-14">
          {groups.archived.length > 0 && (
            <p>
              {grouped(groups.archived.length)} archived{" "}
              {groups.archived.length === 1 ? "project is" : "projects are"} not counted in the
              finding. They are in the list under Archived.
            </p>
          )}
          {foot}
        </div>
      )}
    </div>
  );
}

/** An organisation still coming: the shape of its page, with no words that could turn out wrong; while GitHub is being read, how far that is. */
export function OrgLoading({
  owner,
  done,
  of,
}: {
  owner?: string;
  done?: number | null;
  of?: number | null;
}) {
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
      <WaitingPane
        height={720}
        rows={8}
        words={owner ? `Reading ${owner}’s repositories from GitHub` : "Reading from GitHub"}
        done={done}
        total={of}
        className="px-0"
      />
    </div>
  );
}
