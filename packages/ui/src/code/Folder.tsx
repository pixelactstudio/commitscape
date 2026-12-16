import { useMemo, useState, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, FileCode2, FileText, Flame, Folder as FolderIcon } from "lucide-react";
import type { CodeStory, PersonRef, Risk } from "@commitscape/data";
import { Avatar, Badge } from "../sheet/atoms";
import { Cell, RuleH, Th, Tr } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { Skel } from "../sheet/states";
import { compact, date, grouped, many } from "../format";
import { gitKey } from "../git/source";
import { screenRoute } from "../route";
import { isFolderPath } from "./address";
import { useCode } from "./context";
import { bare, entriesOf, type Entry } from "./entries";
import { ageOf, textQuery } from "./data";
import { plainMarkdown } from "./markdown";

const OWNERS_SHOWN = 4;
const COMMITS_SHOWN = 5;
const README = /^readme(\.(md|markdown|mdx|txt|rst))?$/i;

const modified = (e: MouseEvent) =>
  e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

function AreaRow({ entry, top, now }: { entry: Entry; top: number; now: number }) {
  const { open, href } = useCode();
  const Icon = entry.dir ? FolderIcon : FileCode2;
  return (
    <Tr className="relative">
      <Cell grow className="gap-2">
        <Icon size={14} strokeWidth={1.75} aria-hidden className="flex-none text-ink-3" />
        <a
          href={href(entry.path)}
          onClick={(e) => {
            if (modified(e)) return;
            e.preventDefault();
            open(entry.path);
          }}
          className="min-w-0 truncate t-body-m text-ink no-underline after:absolute after:inset-0 hover:underline"
        >
          {entry.name}
        </a>
        {entry.island && (
          <Badge tone="active" title="A Knowledge Island: one person holds most of it">
            Island
          </Badge>
        )}
        {entry.hot && (
          <Flame size={12} aria-label="Holds a Hotspot" className="flex-none text-ink-3" />
        )}
      </Cell>
      <Cell w={170} className="gap-2">
        {entry.owner ? (
          <>
            <Avatar login={entry.owner.person.login} name={entry.owner.person.name} size={20} />
            <span className="min-w-0 truncate t-small text-ink">{entry.owner.person.name}</span>
            {entry.owner.share !== null && (
              <span className="flex-none t-small text-ink-3 tabular-nums">
                {Math.round(entry.owner.share * 100)}%
              </span>
            )}
            {entry.gone && <Badge tone="gone">Gone</Badge>}
          </>
        ) : (
          <span className="t-small text-ink-3">–</span>
        )}
      </Cell>
      <Cell w={52} num className="t-body">
        {entry.lines > 0 ? compact(entry.lines) : "–"}
      </Cell>
      <Cell w={120} num className="gap-2.5">
        <Meter value={entry.commits} max={top} width={72} label={`${entry.name}: commits`} />
        <span className="w-8 text-end t-body-m">{grouped(entry.commits)}</span>
      </Cell>
      <Cell w={64} num className="t-small text-ink-3">
        {entry.last
          ? ageOf(entry.last, now) === "today"
            ? "today"
            : `${ageOf(entry.last, now)} ago`
          : "–"}
      </Cell>
    </Tr>
  );
}

function Latest({ path }: { path: string }) {
  const { git, route, link } = useCode();
  const log = useQuery({
    queryKey: gitKey(git, "log", path, 1),
    queryFn: () => git.log(path, 1),
    staleTime: Infinity,
    retry: 1,
  });
  const name = bare(path).split("/").pop() || "this folder";
  const commits = log.data?.commits.slice(0, COMMITS_SHOWN);
  if (log.isError || commits?.length === 0) return null;
  return (
    <section aria-label={`Latest in ${name}`} className="flex flex-col gap-1 px-4 pt-5">
      <div className="flex h-[26px] items-center justify-between">
        <h3 className="m-0 t-small-m text-ink-2">Latest in {name}</h3>
        {log.data && (
          <a
            href={link({ ...screenRoute(route, "commits"), under: path })}
            className="inline-flex items-center gap-1 t-small-m text-ink-2 no-underline hover:text-ink"
          >
            All {grouped(log.data.total)}
            <ArrowRight size={14} aria-hidden className="text-ink-3" />
          </a>
        )}
      </div>
      {commits ? (
        <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
          {commits.map((c) => (
            <a
              key={c.sha}
              href={`${git.github}/commit/${c.sha}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-[42px] items-center gap-4 text-inherit no-underline hover:bg-hover"
            >
              <span className="w-[52px] flex-none font-mono text-[11.5px] text-ink-3">
                {c.sha.slice(0, 7)}
              </span>
              <span className="min-w-0 flex-1 truncate t-body text-ink">{c.subject}</span>
              <span className="flex-none t-small text-ink-3">{date(c.at)}</span>
            </a>
          ))}
        </div>
      ) : (
        <div aria-hidden className="flex flex-col gap-3 py-2">
          {Array.from({ length: COMMITS_SHOWN }, (_, i) => (
            <Skel key={i} w={`${50 + ((i * 17) % 40)}%`} h={11} />
          ))}
        </div>
      )}
    </section>
  );
}

function Readme({ path }: { path: string }) {
  const { git, tree, raw } = useCode();
  const at = tree
    ? tree.paths.findIndex(
        (p) =>
          p.startsWith(path) &&
          !p.slice(path.length).includes("/") &&
          README.test(p.slice(path.length)),
      )
    : -1;
  const file = at >= 0 ? tree?.paths[at] : undefined;
  const sha = at >= 0 ? (tree?.sha[at] ?? "") : "";
  const text = useQuery({ ...textQuery(git, raw, file ?? "", sha), enabled: !!file && sha !== "" });
  const words = useMemo(
    () => (text.data ? plainMarkdown(text.data).trim().slice(0, 600) : ""),
    [text.data],
  );
  if (!file || text.isError || (text.data !== undefined && words === "")) return null;
  return (
    <section aria-label={file} className="flex flex-col gap-2 px-4 pt-5 pb-6">
      <h3 className="m-0 flex items-center gap-1.5 t-small-m text-ink-2">
        <FileText size={14} aria-hidden className="text-ink-3" />
        {file.split("/").join(" / ")}
      </h3>
      {text.data === undefined ? (
        <Skel w="70%" h={11} />
      ) : (
        <p className="m-0 max-w-[620px] t-body text-ink-2 text-pretty whitespace-pre-line">
          {words}
        </p>
      )}
    </section>
  );
}

/** A folder on the Code screen: what is right inside it with who holds each part, how much each changes and when it last did, the latest commits in it and its read-me. */
export function FolderView({
  path,
  hot,
  risk,
  now,
}: {
  path: string;
  hot: ReadonlyMap<string, number>;
  risk: Risk | undefined;
  now: number;
}) {
  const { tree } = useCode();
  const base = isFolderPath(path) ? path : `${path}/`;
  const entries = useMemo(
    () => (tree ? entriesOf(tree, base, hot, risk) : null),
    [tree, base, hot, risk],
  );
  if (!entries)
    return (
      <div aria-busy className="flex flex-col gap-3 px-4 py-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skel key={i} h={14} />
        ))}
      </div>
    );
  const top = Math.max(1, ...entries.map((e) => e.commits));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div role="table" aria-label="What is in this folder" className="flex flex-col px-2 pt-2">
        <Th>
          <Cell grow>Name</Cell>
          <Cell w={170}>Main owner</Cell>
          <Cell w={52} num>
            Lines
          </Cell>
          <Cell w={120} num>
            Commits
          </Cell>
          <Cell w={64} num>
            Changed
          </Cell>
        </Th>
        <div className="flex flex-col [&>*]:border-t [&>*]:border-rule">
          {entries.map((e) => (
            <AreaRow key={e.path} entry={e} top={top} now={now} />
          ))}
        </div>
      </div>
      <Latest path={base} />
      <Readme path={base} />
    </div>
  );
}

function OwnerLine({ person, share, gone }: { person: PersonRef; share: number; gone: boolean }) {
  return (
    <div className="flex h-7 items-center gap-2">
      <Avatar login={person.login} name={person.name} size={16} />
      <span className="min-w-0 flex-1 truncate t-small text-ink">{person.name}</span>
      {gone && <Badge tone="gone">Gone</Badge>}
      <Meter
        value={share}
        width={40}
        tone={gone ? "gone" : "active"}
        label={`${person.name}'s share of its commits`}
      />
      <span className="w-8 text-end t-small-m text-ink tabular-nums">
        {Math.round(share * 100)}%
      </span>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex h-[26px] items-center justify-between gap-3">
      <span className="flex-none t-small text-ink-3">{label}</span>
      <span className="min-w-0 truncate t-small-m text-ink tabular-nums">{value}</span>
    </div>
  );
}

/** The strip beside a folder: its Bus Factor and Hotspots, its facts, and who holds it by share of its commits. */
export function FolderStrip({
  path,
  story,
  hot,
  risk,
}: {
  path: string;
  story: CodeStory | undefined;
  hot: ReadonlyMap<string, number>;
  risk: Risk | undefined;
}) {
  const { route, link } = useCode();
  const [all, setAll] = useState(false);
  const base = isFolderPath(path) ? path : `${path}/`;
  if (!story)
    return (
      <div aria-hidden className="flex flex-col gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skel key={i} h={12} />
        ))}
      </div>
    );
  const held = risk?.folders.find((f) => bare(f.folder) === bare(base));
  const owners: { person: PersonRef; share: number; gone: boolean }[] = held
    ? held.owners.map((o) => ({ person: o.person, share: o.share, gone: o.state === "gone" }))
    : story.holders.map((h) => ({ person: h.person, share: h.share, gone: false }));
  const bus = held?.bus_factor ?? story.busFactor;
  const hotspots = [...hot.keys()].filter((p) => p.startsWith(base)).length;
  const islands = (risk?.islands ?? []).filter((i) => `${bare(i.folder)}/`.startsWith(base));
  const shown = all ? owners : owners.slice(0, OWNERS_SHOWN);
  const last = story.last;
  return (
    <>
      <section aria-label="This folder" className="flex flex-col gap-2.5">
        {(bus !== null || hotspots > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {bus !== null && <Badge>Bus Factor {bus}</Badge>}
            {hotspots > 0 && <Badge outline>{many(hotspots, "Hotspot", "Hotspots")}</Badge>}
          </div>
        )}
        <div className="flex flex-col">
          <Fact label="Code lines" value={compact(story.lines)} />
          <Fact label="Files" value={grouped(story.files)} />
          <Fact label="Churn" value={many(story.commits, "commit", "commits")} />
          {risk && (
            <Fact
              label="Knowledge Islands"
              value={
                islands.length === 0
                  ? "none"
                  : `${grouped(islands.length)}, ${bare(islands[0]?.folder ?? "")
                      .split("/")
                      .pop()}`
              }
            />
          )}
          <Fact
            label="Last change"
            value={
              last
                ? `${story.anchor - last.at < 86_400 ? "today" : date(last.at)}${last.person ? `, by ${last.person.name}` : ""}`
                : "–"
            }
          />
        </div>
      </section>
      <RuleH />
      <section aria-label="Owners" className="flex flex-col gap-2">
        <h2 className="m-0 t-small-m text-ink-2">Owners, by share of its commits</h2>
        {owners.length === 0 ? (
          <p className="m-0 t-small text-ink-3">No commit that counts touched it.</p>
        ) : (
          <div className="flex flex-col">
            {shown.map((o) => (
              <OwnerLine key={`${o.person.name}-${o.person.login}`} {...o} />
            ))}
            {!all && owners.length > shown.length && (
              <button
                type="button"
                onClick={() => setAll(true)}
                className="plain-button self-start pt-1 t-small-m text-ink-2 hover:text-ink"
              >
                {grouped(owners.length - shown.length)} more
              </button>
            )}
          </div>
        )}
      </section>
      <RuleH />
      <div className="flex items-center justify-between">
        <a
          href={link(screenRoute(route, "risk"))}
          className="inline-flex items-center gap-1 t-small-m text-ink-2 no-underline hover:text-ink"
        >
          Open in Risk
          <ArrowRight size={14} aria-hidden className="text-ink-3" />
        </a>
        <a
          href={link({ ...screenRoute(route, "commits"), under: base })}
          className="inline-flex items-center gap-1 t-small-m text-ink-2 no-underline hover:text-ink"
        >
          History
          <ArrowRight size={14} aria-hidden className="text-ink-3" />
        </a>
      </div>
    </>
  );
}
