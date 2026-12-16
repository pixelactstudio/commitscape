import { useState, type ReactNode } from "react";
import { ArrowRight, FileCode2, FlaskConical } from "lucide-react";
import type { CodeStory, File as FileData, FileOwner, PersonRef } from "@commitscape/data";
import { useLogin } from "../components/login";
import { Avatar, Badge } from "../sheet/atoms";
import { RuleH } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { Skel } from "../sheet/states";
import { roleTone, type Mark } from "../sheet/tones";
import { niceMax } from "../sheet/chart";
import { date, grouped, many } from "../format";
import { screenRoute } from "../route";
import { nameOf, parentOf } from "./address";
import { useCode } from "./context";
import { PersonLink } from "../kit/link";
import { FilePulls, FileReleases, FileReviewersList } from "./StripLinks";

const OWNERS_SHOWN = 4;
const COUPLED_SHOWN = 5;

const ROLE_WORD: Record<string, string> = {
  code: "Code",
  test: "Test",
  docs: "Docs",
  ci: "CI",
  dependencies: "Dependencies",
};

function FactRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex h-[26px] items-center justify-between gap-3">
      <span className="flex-none t-small whitespace-nowrap text-ink-3">{label}</span>
      <span className="min-w-0 truncate t-small-m text-ink tabular-nums">{value}</span>
    </div>
  );
}

function Block({ title, aux, children }: { title: string; aux?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 t-small-m text-ink-2">{title}</h2>
        {aux && <span className="t-micro text-ink-3">{aux}</span>}
      </div>
      {children}
    </section>
  );
}

const presenceTone = (state: FileOwner["state"]): Mark =>
  state === "gone" ? "gone" : state === "quiet" ? "quiet" : "active";

function OwnerRow({
  person,
  share,
  tone,
  badge,
}: {
  person: PersonRef;
  share: number;
  tone: Mark;
  badge?: ReactNode;
}) {
  const login = useLogin(person);
  return (
    <div className="flex h-7 items-center gap-2">
      <Avatar login={login} name={person.name} size={16} />
      <PersonLink id={person.id} className="min-w-0 flex-1 truncate t-small text-ink">
        {person.name}
      </PersonLink>
      {badge}
      <Meter value={share} width={40} tone={tone} label={`${person.name}'s share of its commits`} />
      <span className="w-8 text-end t-small-m text-ink tabular-nums">
        {Math.round(share * 100)}%
      </span>
    </div>
  );
}

function More({ n, onClick }: { n: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="plain-button self-start pt-1 t-small-m text-ink-2 hover:text-ink"
    >
      {grouped(n)} more
    </button>
  );
}

function Owners({ file }: { file: FileData }) {
  const [all, setAll] = useState(false);
  const owners = file.owners;
  if (owners.length === 0)
    return <p className="m-0 t-small text-ink-3">No commit that counts touched it.</p>;
  const only = owners[0];
  if (owners.length === 1 && only)
    return (
      <p className="m-0 t-small text-ink-2">
        All <PersonLink id={only.person.id}>{only.person.name}</PersonLink>'s
        {file.first_seen ? ` since ${date(file.first_seen)}` : ""}.
      </p>
    );
  const shown = all ? owners : owners.slice(0, OWNERS_SHOWN);
  const total = file.lists.owners?.total ?? owners.length;
  return (
    <div className="flex flex-col">
      {shown.map((o) => (
        <OwnerRow
          key={o.person.id}
          person={o.person}
          share={o.share}
          tone={presenceTone(o.state)}
          badge={
            o.state === "gone" || o.state === "quiet" ? (
              <Badge tone={o.state}>{o.state === "gone" ? "Gone" : "Quiet"}</Badge>
            ) : undefined
          }
        />
      ))}
      {!all && total > shown.length && (
        <More n={total - shown.length} onClick={() => setAll(true)} />
      )}
    </div>
  );
}

function Coupled({ file }: { file: FileData }) {
  const { open, href } = useCode();
  const [all, setAll] = useState(false);
  if (file.coupled.length === 0)
    return (
      <p className="m-0 t-small text-ink-3">It changes with no one file often enough to say.</p>
    );
  const ranked = [...file.coupled].sort(
    (a, b) => b.degree - a.degree || a.path.localeCompare(b.path),
  );
  const shown = all ? ranked : ranked.slice(0, COUPLED_SHOWN);
  const home = parentOf(file.path);
  return (
    <div className="flex flex-col">
      {shown.map((c) => {
        const test = c.kind === "test_with_source" || c.role === "test";
        const tone: Mark = test ? "sky" : parentOf(c.path) === home ? "violet" : "orange";
        const Icon = test ? FlaskConical : FileCode2;
        return (
          <a
            key={c.path}
            href={href(c.path)}
            onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              open(c.path);
            }}
            title={`${c.path}: in ${many(c.together, "commit", "commits")} together`}
            className="row-hover -mx-1 flex h-7 items-center gap-1.5 rounded-md px-1 no-underline"
          >
            <Icon size={14} strokeWidth={1.75} aria-hidden className="flex-none text-ink-3" />
            <span className="min-w-0 flex-1 truncate t-small text-ink">{nameOf(c.path)}</span>
            <Meter value={c.degree} max={1} width={40} tone={tone} />
            <span className="w-8 text-end t-small-m text-ink-2 tabular-nums">
              {c.degree.toFixed(2)}
            </span>
          </a>
        );
      })}
      {!all && file.coupled.length > shown.length && (
        <More n={file.coupled.length - shown.length} onClick={() => setAll(true)} />
      )}
    </div>
  );
}

function SizeChart({ file, since }: { file: FileData; since: number }) {
  const points = file.size;
  if (points.length < 2)
    return (
      <p className="m-0 t-small text-ink-3">{file.size_why ?? "Too little history to draw."}</p>
    );
  const W = 220;
  const H = 64;
  const base = H - 14;
  const { top } = niceMax(Math.max(1, ...points.map((p) => p.lines)));
  const step = W / points.length;
  const first = points[0];
  const last = points.at(-1);
  return (
    <svg
      width="100%"
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Its lines at each quarter's end, from ${first ? grouped(first.lines) : 0} to ${last ? grouped(last.lines) : 0}`}
      className="block overflow-visible"
    >
      {points.map((p, i) => {
        const h = Math.max(p.lines > 0 ? 1.5 : 0, (p.lines / top) * (base - 4));
        return (
          <rect
            key={p.start}
            x={i * step + 1}
            y={base - h}
            width={Math.max(1, step - 2)}
            height={h}
            rx={1}
            fill={p.start + 92 * 86_400 > since ? "var(--data)" : "var(--data-past)"}
          />
        );
      })}
      <line
        x1={0}
        x2={W}
        y1={base}
        y2={base}
        stroke="var(--chart-axis)"
        vectorEffect="non-scaling-stroke"
      />
      {first && (
        <text x={0} y={H - 2} className="t-tick" fill="var(--chart-tick)">
          {new Date(first.start * 1000).getUTCFullYear()}
        </text>
      )}
      {last && (
        <text x={W} y={H - 2} textAnchor="end" className="t-tick" fill="var(--chart-tick)">
          {new Date(last.start * 1000).getUTCFullYear()}
        </text>
      )}
    </svg>
  );
}

function StripSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-[18px]">
      <div className="flex gap-1.5">
        <Skel w={44} h={20} />
        <Skel w={72} h={20} />
      </div>
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex justify-between">
            <Skel w={64} />
            <Skel w={56} />
          </div>
        ))}
      </div>
      <RuleH />
      <div className="flex flex-col gap-3">
        <Skel w={52} />
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-2">
            <Skel w={16} h={16} round />
            <Skel w={`${40 + i * 10}%`} />
          </div>
        ))}
      </div>
    </div>
  );
}

function History({ path, commits }: { path: string; commits: number | null }) {
  const { route, link } = useCode();
  return (
    <a
      href={link({ ...screenRoute(route, "commits"), under: path === "" ? undefined : path })}
      className="inline-flex items-center gap-1 t-small-m text-ink-2 no-underline hover:text-ink"
    >
      {commits === null ? "History" : `History, ${many(commits, "commit", "commits")}`}
      <ArrowRight size={14} aria-hidden className="text-ink-3" />
    </a>
  );
}

/** The strip beside a file: its Role and Hotspot rank, its facts, who owns it with their Presence, the files it changes with, its size over time, and the way to its commits. */
export function FileStrip({
  file,
  story,
  rank,
  failed,
  since,
}: {
  file: FileData | null;
  story: CodeStory | undefined;
  rank: number | undefined;
  failed: boolean;
  since: number;
}) {
  const last = story?.last;
  if (!file)
    return failed ? (
      <p className="m-0 t-small text-ink-3">
        What the Report knows of this file could not be read.
      </p>
    ) : (
      <StripSkeleton />
    );
  const now = story?.anchor ?? 0;
  const lastWords = last
    ? `${now - last.at < 86_400 ? "today" : date(last.at)}${last.person ? `, by ${last.person.name}` : ""}`
    : file.last_touched
      ? date(file.last_touched)
      : "–";
  return (
    <>
      <section aria-label="This file" className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={roleTone(file.role)}>{ROLE_WORD[file.role] ?? file.role}</Badge>
          {rank !== undefined && (
            <Badge outline title="Ranked by Churn times lines over the Risk screen's Window">
              Hotspot #{rank}
            </Badge>
          )}
        </div>
        <div className="flex flex-col">
          <FactRow label="Lines" value={file.lines === null ? "–" : grouped(file.lines)} />
          <FactRow label="Churn" value={many(file.churn, "commit", "commits")} />
          {file.complexity !== null && (
            <FactRow label="Complexity" value={grouped(file.complexity)} />
          )}
          {file.first_seen !== null && <FactRow label="First seen" value={date(file.first_seen)} />}
          <FactRow label="Last change" value={lastWords} />
        </div>
      </section>
      <RuleH />
      <Block title="Owners">
        <Owners file={file} />
      </Block>
      <RuleH />
      <Block title="Pull requests">
        <FilePulls path={file.path} />
      </Block>
      <RuleH />
      <Block title="Reviewers" aux="review comments, last year">
        <FileReviewersList path={file.path} />
      </Block>
      <RuleH />
      <Block title="Released in">
        <FileReleases file={file} />
      </Block>
      <RuleH />
      <Block title="Changes with">
        <Coupled file={file} />
      </Block>
      <RuleH />
      <Block title="Size over time" aux="lines, a quarter each">
        <SizeChart file={file} since={since} />
      </Block>
      <RuleH />
      <History path={file.path} commits={story?.commits ?? null} />
    </>
  );
}
