import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  Flame,
  FlaskConical,
  Link as LinkIcon,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
} from "lucide-react";
import {
  PULL_SIZES,
  pullSizeOf,
  type Companion,
  type PersonRef,
  type PullFileOwner,
  type PullHeader,
  type PullInsight,
  type PullHolder,
} from "@commitscape/data";
import { date, grouped, many } from "../format";
import { useGit } from "../git/source";
import type { Go, Route } from "../route";
import { Avatar, Badge, FileCell, Presence, Signed, cx } from "../sheet/atoms";
import { Button, MoreLink, Segmented } from "../sheet/controls";
import { GitHubMark } from "../sheet/icons";
import { Col, Columns, Kv, RuleH, RuleV, Rows, SecHead, Section } from "../sheet/layout";
import { Diverging as Bars } from "../sheet/marks";
import { SectionState, Skel, SkelLedger, SkelRows } from "../sheet/states";
import { ink, PULL } from "../sheet/tones";
import { EntityLink, PersonLink } from "../kit/link";
import * as to from "../to";
import { agoOf } from "./model";
import { ChecksBadge, ClosesLine } from "./Closes";
import { ReleasedIn } from "./ReleasedIn";
import { folderOf, groupsOf, nameOf, type Group } from "./groups";
import { headerQuery, insightQuery, keptQuery } from "./queries";
import { useRepo } from "../story/context";

const FILES_SHOWN = 12;

const STATE = {
  open: { Icon: GitPullRequest, word: "Open" },
  merged: { Icon: GitMerge, word: "Merged" },
  closed: { Icon: GitPullRequestClosed, word: "Closed" },
  draft: { Icon: GitPullRequestDraft, word: "Draft" },
} as const;

/** One pull request: its head and what it carries (Hotspots, missing partners, Knowledge Islands, owners gone), what it changes by Area with each file's holder, its conversation and commits, who holds its files and the Hotspots it touches. */
export function PullPage({ number, go }: { number: number; route: Route; go: Go }) {
  const git = useGit();
  const header = useQuery(headerQuery(git, number));
  const [by, setBy] = useState<"area" | "size">("area");
  const h = header.data;
  const insight = useQuery(insightQuery(git, number));
  const kept = useQuery(keptQuery(git, number, h?.git === true));
  if (header.isError) {
    const missing =
      header.error instanceof Error && /No such pull request/.test(header.error.message);
    return (
      <Section last>
        <SectionState
          kind={missing ? "empty" : "error"}
          icon={GitPullRequest}
          title={
            missing ? `No pull request #${number} was read` : "The pull request could not be read"
          }
          text={
            missing
              ? "It may be an issue, or newer than the last read."
              : header.error instanceof Error
                ? header.error.message
                : undefined
          }
          action={
            missing
              ? { label: `#${number} on GitHub`, href: `${git.github}/pull/${number}` }
              : { label: "Try again", onClick: () => void header.refetch() }
          }
          minHeight={320}
        />
      </Section>
    );
  }
  if (!h) return <PullSkeleton />;
  const anchor = Math.max(git.status.builtAt, h.updatedAt);
  const i = insight.data;
  const c = i?.companion ?? null;
  const groups = i
    ? by === "size"
      ? [
          {
            folder: "",
            files: i.files,
            missing: (i.companion?.missing ?? []).map((m) => ({
              partner: m.partner,
              changed: m.changed,
              probability: m.probability,
            })),
          },
        ]
      : groupsOf(i)
    : [];
  const owners = new Map((i?.owners ?? []).map((o) => [o.path, o]));
  const areas = new Set((i?.files ?? []).map((f) => folderOf(f.path))).size;
  return (
    <div className="flex w-full flex-col">
      <Head h={h} anchor={anchor} github={git.github} insight={i ?? null} areas={areas} />
      <RuleH />
      <Section label="The pull request" last>
        <Columns>
          <Col w={680} className="gap-10">
            <div className="flex flex-col gap-4">
              <SecHead
                title="What it changes"
                sub={
                  i
                    ? `${many(i.filesTotal || h.changedFiles || 0, "file", "files")} in ${many(areas, "Area", "Areas")}: each with its lines, the person who holds it and what it carries.`
                    : "Each file with its lines and the person who holds it."
                }
                right={
                  <Segmented
                    label="Group the files"
                    value={by}
                    options={[
                      { value: "area", label: "By Area" },
                      { value: "size", label: "By size" },
                    ]}
                    onChange={setBy}
                  />
                }
              />
              {insight.isError ? (
                <SectionState
                  kind="error"
                  title="What it changes could not be read"
                  action={{ label: "Try again", onClick: () => void insight.refetch() }}
                />
              ) : !i ? (
                <SkelRows n={8} avatar={false} />
              ) : i.files.length === 0 ? (
                <SectionState
                  title="No files to show"
                  text={
                    i.source === "none"
                      ? "Its files were not kept and no commit on main names it yet."
                      : "It changes no file."
                  }
                  minHeight={200}
                />
              ) : (
                <Changes
                  groups={groups}
                  owners={owners}
                  companion={c}
                  author={h.author}
                  total={i.filesTotal}
                  flat={by === "size"}
                />
              )}
            </div>
            <div className="flex flex-col gap-4">
              <SecHead
                title="Conversation"
                sub="From GitHub, newest last."
                right={<MoreLink href={`${git.github}/pull/${number}`}>On GitHub</MoreLink>}
              />
              {git.conversation(number)}
            </div>
            <Commits
              h={h}
              kept={kept.data?.commits ?? null}
              total={kept.data?.commitsTotal ?? h.commits ?? 0}
              landed={i?.landed ?? []}
              anchor={anchor}
            />
          </Col>
          <Col className="gap-10">
            <Review h={h} />
            {c && <Leans c={c} />}
            <Holders
              holders={i?.holders ?? []}
              owners={i?.owners ?? []}
              author={h.author}
              loading={!i}
            />
            <div className="flex flex-col gap-3">
              <SecHead
                title="Hotspots it touches"
                right={
                  <MoreLink onClick={() => go({ screen: "risk", pr: undefined })}>Risk</MoreLink>
                }
              />
              {!i ? (
                <SkelRows n={2} avatar={false} />
              ) : !c ? (
                <SectionState
                  title="Nothing to set against Risk"
                  text="Its files are not known to the last Build."
                  minHeight={100}
                />
              ) : c.hotspots.length === 0 ? (
                <SectionState
                  kind="clear"
                  title="No Hotspot touched"
                  text="None of its files is among the busiest of the year."
                  minHeight={100}
                />
              ) : (
                <Hotspots c={c} files={i?.files ?? []} />
              )}
            </div>
            <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
              {h.base && <Kv label="Base" value={h.base} />}
              {h.labels.length > 0 && (
                <Kv label="Labels" value={h.labels.map((l) => l.name).join(", ")} />
              )}
              <Kv
                label="Size"
                value={
                  PULL_SIZES.find((p) => p.id === pullSizeOf(h.additions + h.deletions))?.label ??
                  "–"
                }
                aux={
                  <span>
                    <span className="text-add">+{grouped(h.additions)}</span>{" "}
                    <span className="text-remove">−{grouped(h.deletions)}</span>
                    {h.changedFiles !== null ? ` in ${many(h.changedFiles, "file", "files")}` : ""}
                  </span>
                }
              />
            </div>
          </Col>
        </Columns>
      </Section>
    </div>
  );
}

const REVIEW_WORDS: Record<string, string> = {
  approved: "Approved",
  changes_requested: "Changes requested",
  commented: "Commented",
  dismissed: "Dismissed",
};

function Review({ h }: { h: PullHeader }) {
  const viewer = useRepo()?.viewer?.toLowerCase() ?? null;
  const asked = h.reviewers.filter(
    (r) => !h.reviews.some((v) => v.login.toLowerCase() === r.toLowerCase()),
  );
  const rows = [
    ...asked.map((login) => ({ login, state: null as string | null })),
    ...h.reviews.map((r) => ({ login: r.login, state: r.state as string | null })),
  ];
  const approved = h.reviews.some((r) => r.state === "approved");
  return (
    <div className="flex flex-col gap-3">
      <SecHead title="Review" />
      {rows.length === 0 ? (
        <p className="m-0 t-small text-ink-3">Nobody was asked to review it, and nobody has.</p>
      ) : (
        <div className="flex flex-col">
          {rows.map((r) => {
            const you = viewer !== null && r.login.toLowerCase() === viewer;
            return (
              <div key={r.login} className="flex h-9 items-center gap-2">
                <Avatar login={r.login} name={r.login} size={20} />
                <span className="min-w-0 flex-1 truncate t-body text-ink">
                  {you ? "You" : r.login}
                </span>
                {r.state ? (
                  <span className="t-small text-ink-2">{REVIEW_WORDS[r.state] ?? r.state}</span>
                ) : (
                  <Badge tone={you ? "brand" : undefined}>{you ? "Waiting on you" : "Asked"}</Badge>
                )}
              </div>
            );
          })}
        </div>
      )}
      {h.state === "open" && !approved && (
        <p className="m-0 t-small text-ink-3">No approval yet.</p>
      )}
    </div>
  );
}

function Head({
  h,
  anchor,
  github,
  insight,
  areas,
}: {
  h: PullHeader;
  anchor: number;
  github: string;
  insight: PullInsight | null;
  areas: number;
}) {
  const state = h.state === "open" && h.draft ? "draft" : h.state;
  const look = STATE[state];
  const size = PULL_SIZES.find((p) => p.id === pullSizeOf(h.additions + h.deletions))?.label;
  const verb =
    h.state === "merged" ? "merged" : h.state === "closed" ? "wanted to merge" : "wants to merge";
  const tests = insight?.companion?.tests;
  const folders = [
    ...new Set((insight?.files ?? []).map((f) => nameOf(folderOf(f.path)) || "the root")),
  ].slice(0, 3);
  const comments = h.comments ?? 0;
  return (
    <section
      aria-label={`Pull request ${h.number}`}
      className="flex w-full flex-col gap-6 px-4 pt-6 pb-6 sm:px-sheet-pad"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="m-0 t-display text-ink">
              <span className="text-ink-3">#{h.number}</span> {h.title}
            </h2>
            <Badge tone={PULL[state]}>
              <look.Icon size={12} aria-hidden />
              {look.word}
            </Badge>
            {h.checks && (
              <ChecksBadge state={h.checks} title="The checks on its last commit, as GitHub said" />
            )}
          </div>
          <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 t-body text-ink-2">
            {h.author && <Avatar login={h.author} name={h.author} size={20} />}
            <PersonLink login={h.author} className="font-medium text-ink">
              {h.author ?? "Someone"}
            </PersonLink>
            <span>
              {verb} {h.commits !== null ? many(h.commits, "commit", "commits") : "commits"} into
            </span>
            <span className="font-medium text-ink">{h.base ?? "main"}</span>
            {h.head && (
              <>
                <span>from</span>
                <span className="font-medium text-ink">
                  {h.fork && h.headOwner ? `${h.headOwner}:${h.head}` : h.head}
                </span>
              </>
            )}
            <span className="text-ink-3">· opened {agoOf(anchor, h.createdAt)}</span>
            <ReleasedIn number={h.number} merged={h.state === "merged"} />
            <ClosesLine closes={h.closes} />
          </p>
        </div>
        <span className="flex items-center gap-2">
          <CopyLink />
          <Button
            variant={h.state === "open" ? "primary" : "secondary"}
            icon={GitHubMark}
            href={`${github}/pull/${h.number}`}
            external
          >
            {h.state === "open" ? "Review on GitHub" : "On GitHub"}
          </Button>
        </span>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:gap-0">
        <Reading
          label="Changes"
          value={h.changedFiles !== null ? many(h.changedFiles, "file", "files") : "–"}
          sub={`+${grouped(h.additions)} −${grouped(h.deletions)}, size ${size}`}
        />
        <RuleV className="mx-6" />
        <Reading
          label="Areas"
          value={insight ? `${grouped(areas)}` : "–"}
          sub={folders.join(", ") || "–"}
        />
        <RuleV className="mx-6" />
        <Reading
          label="Reviewers"
          value={
            h.reviews.length === 0
              ? "None yet"
              : h.reviews
                  .map((r) => r.login)
                  .slice(0, 2)
                  .join(" and ") + (h.reviews.length > 2 ? ` and ${h.reviews.length - 2} more` : "")
          }
          sub={`${many(comments, "comment", "comments")}, ${h.decision === "approved" ? "approved" : h.decision === "changes_requested" ? "changes requested" : h.reviews.length === 0 ? "no review yet" : "reviewed"}`}
        />
        <RuleV className="mx-6" />
        <Reading
          label="Tests"
          value={tests ? (tests.changed_tests ? "Changed" : "Not changed") : "–"}
          sub={
            tests && tests.commits > 0
              ? `${tests.usual ? "as" : "unlike"} in ${Math.round(tests.share * 100)}% of the author’s code commits`
              : "no code commits to compare"
          }
        />
        <RuleV className="mx-6" />
        <Reading
          label="Labels"
          value={
            h.labels.length > 0
              ? h.labels
                  .map((l) => l.name)
                  .slice(0, 2)
                  .join(", ")
              : "None"
          }
          sub={`base ${h.base ?? "main"}`}
        />
      </div>
    </section>
  );
}

function CopyLink() {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="ghost"
      icon={done ? Check : LinkIcon}
      label={done ? "Link copied" : "Copy the link to this pull request"}
      onClick={() => {
        void navigator.clipboard?.writeText(window.location.href).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 2000);
        });
      }}
    />
  );
}

function Reading({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="t-small text-ink-3">{label}</span>
      <span className="truncate t-figure-m text-ink">{value}</span>
      <span className="t-small text-ink-2">{sub}</span>
    </div>
  );
}

function Owner({ o, author }: { o: PullFileOwner | undefined; author: string | null }) {
  if (!o) return <span className="t-small text-ink-3">new in this pull request</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar login={o.person.login} name={o.person.name} size={20} />
      <PersonLink id={o.person.id} className="truncate t-body text-ink">
        {o.person.name}
      </PersonLink>
      <span className="t-small text-ink-3 tabular-nums">{Math.round(o.share * 100)}%</span>
      {o.person.login && author && o.person.login.toLowerCase() === author.toLowerCase() && (
        <span className="t-small text-ink-3">author</span>
      )}
      {o.state !== "active" && (
        <Badge tone={o.state}>{o.state === "gone" ? "Gone" : "Quiet"}</Badge>
      )}
    </span>
  );
}

function Changes({
  groups,
  owners,
  companion,
  author,
  total,
  flat,
}: {
  groups: Group[];
  owners: Map<string, PullFileOwner>;
  companion: Companion | null;
  author: string | null;
  total: number;
  flat: boolean;
}) {
  const [all, setAll] = useState(false);
  const hot = new Set((companion?.hotspots ?? []).map((x) => x.path));
  const islands = (companion?.islands ?? []).map((x) => x.folder.replace(/\/$/, ""));
  const max = Math.max(
    1,
    ...groups.flatMap((g) => g.files.map((f) => Math.max(f.added ?? 0, f.removed ?? 0))),
  );
  const before = groups.map((_, i) => groups.slice(0, i).reduce((n, g) => n + g.files.length, 0));
  const shown = groups
    .map((g, i) => ({
      ...g,
      files: all ? g.files : g.files.slice(0, Math.max(0, FILES_SHOWN - (before[i] ?? 0))),
    }))
    .filter((g) => g.files.length > 0);
  const hidden =
    groups.reduce((s, g) => s + g.files.length, 0) - shown.reduce((s, g) => s + g.files.length, 0);
  return (
    <div className="flex w-full flex-col overflow-x-auto">
      <div className="min-w-[720px]">
        <div className="flex h-7 items-center gap-4 px-2 t-th text-ink-3">
          <span className="w-[200px]">File</span>
          <span className="w-[168px] text-center">Removed, added</span>
          <span className="w-[84px] text-end">Lines</span>
          <span className="flex-1">Holder, share</span>
          <span className="w-24 text-end">Carries</span>
        </div>
        {shown.map((g) => (
          <div key={g.folder} className="flex flex-col border-t border-rule">
            <div className={cx("flex h-7 items-center gap-1.5 px-2", flat && "hidden")}>
              {g.folder === "" ? (
                <span className="t-small-m text-ink-2">the root</span>
              ) : (
                <>
                  {folderOf(g.folder) && (
                    <span className="t-small text-ink-3">{nameOf(folderOf(g.folder))} /</span>
                  )}
                  <span className="t-small-m text-ink-2">{nameOf(g.folder)}</span>
                </>
              )}
            </div>
            {g.files.map((f) => {
              const island = islands.some((x) => f.path.startsWith(`${x}/`));
              return (
                <div key={f.path} className="flex min-h-[34px] items-center gap-4 px-2">
                  <span className="flex w-[200px] min-w-0 items-center gap-2">
                    <FileCell
                      path={f.path}
                      meta={!f.head ? "" : undefined}
                      to={f.head ? to.file(f.path) : undefined}
                    />
                    {!owners.has(f.path) && <Badge>New</Badge>}
                  </span>
                  <span className="w-[168px]">
                    <Bars
                      left={f.removed ?? 0}
                      right={f.added ?? 0}
                      max={max}
                      width={168}
                      leftTone="gone"
                      rightTone="active"
                    />
                  </span>
                  <span className="flex w-[84px] justify-end">
                    <Signed added={f.added} removed={f.removed} short />
                  </span>
                  <span className="flex min-w-0 flex-1">
                    <Owner o={owners.get(f.path)} author={author} />
                  </span>
                  <span className="flex w-24 items-center justify-end gap-1.5">
                    {hot.has(f.path) && (
                      <span className="inline-flex items-center gap-1 t-small text-ink-2">
                        <Flame size={13} aria-hidden />
                        Hotspot
                      </span>
                    )}
                    {island && <Badge tone="active">Island</Badge>}
                  </span>
                </div>
              );
            })}
            {g.missing.map((m) => (
              <div
                key={m.partner}
                className="flex min-h-[34px] items-center gap-4 rounded-md px-2"
                style={{ background: "var(--presence-quiet-bg)" }}
              >
                <span
                  className="flex w-[200px] min-w-0 items-center gap-2"
                  style={{ color: ink("quiet") }}
                >
                  <FileCell path={m.partner} meta="" to={to.file(m.partner)} />
                </span>
                <span className="t-small" style={{ color: ink("quiet") }}>
                  Not in this pull request. It changes with {nameOf(m.changed)}{" "}
                  {Math.round(m.probability * 100)}% of the time.
                </span>
              </div>
            ))}
          </div>
        ))}
        {(hidden > 0 || total > groups.reduce((s, g) => s + g.files.length, 0)) && (
          <div className="flex h-9 items-center justify-between border-t border-rule px-2">
            <span className="t-small text-ink-3">
              {hidden > 0
                ? `${many(hidden, "more file", "more files")}`
                : `${grouped(total - groups.reduce((s, g) => s + g.files.length, 0))} more past the first 300`}
            </span>
            {hidden > 0 && <MoreLink onClick={() => setAll(true)}>Show them</MoreLink>}
          </div>
        )}
      </div>
    </div>
  );
}

function Commits({
  h,
  kept,
  total,
  landed,
  anchor,
}: {
  h: PullHeader;
  kept: { sha: string; subject: string; at: number }[] | null;
  total: number;
  landed: PullInsight["landed"];
  anchor: number;
}) {
  const list = kept ?? landed.map((l) => ({ sha: l.sha, subject: l.subject, at: l.at }));
  const sorted = [...list].sort((a, b) => a.at - b.at);
  return (
    <div className="flex flex-col gap-3">
      <SecHead
        title="Commits"
        sub={
          kept
            ? `${many(total, "commit", "commits")}${h.head ? ` on ${h.head}` : ""}, oldest first.`
            : "The commits on main that name it, oldest first."
        }
      />
      {sorted.length === 0 ? (
        <SectionState
          title="No commits kept"
          text="Its commits were not kept at the last Build."
          minHeight={120}
        />
      ) : (
        <Rows>
          {sorted.map((c) => (
            <div key={c.sha} className="flex min-h-[35px] items-center gap-3">
              <EntityLink
                to={to.commit(c.sha)}
                className="w-[60px] shrink-0 t-mono text-ink-3 no-underline hover:underline"
              >
                {c.sha.slice(0, 7)}
              </EntityLink>
              <span className="min-w-0 flex-1 truncate t-body text-ink">{c.subject}</span>
              <span className="shrink-0 t-small text-ink-3">{agoOf(anchor, c.at)}</span>
            </div>
          ))}
        </Rows>
      )}
    </div>
  );
}

function Holders({
  holders,
  owners,
  author,
  loading,
}: {
  holders: PullHolder[];
  owners: PullFileOwner[];
  author: string | null;
  loading: boolean;
}) {
  const held = (p: PersonRef) => owners.filter((o) => o.person.id === p.id);
  const authored = author
    ? owners.filter((o) => o.person.login?.toLowerCase() === author.toLowerCase())
    : [];
  return (
    <div className="flex flex-col gap-3">
      <SecHead title="Who holds these files" sub="Main owners of the changed files at HEAD." />
      {loading ? (
        <SkelRows n={4} />
      ) : holders.length === 0 ? (
        <SectionState
          icon={undefined}
          title={authored.length > 0 ? `All its files are ${author}’s` : "Nobody else holds them"}
          text="No one besides the author changed these files before."
          minHeight={120}
        />
      ) : (
        <div className="flex flex-col">
          <div className="flex h-7 items-center gap-3 px-2 t-th text-ink-3">
            <span className="flex-1">Person</span>
            <span className="w-10 text-end">Files</span>
            <span className="w-14 text-end">Commits</span>
            <span className="w-[84px] text-end">Last commit</span>
          </div>
          <Rows className="border-t border-rule">
            {holders.map((x) => {
              const mine = held(x.person);
              return (
                <div key={x.person.id} className="flex min-h-[52px] items-center gap-3 px-2">
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <Avatar login={x.person.login} name={x.person.name} size={24} />
                    <span className="flex min-w-0 flex-col">
                      <span className="flex items-center gap-1.5">
                        <PersonLink id={x.person.id} className="truncate t-body-m text-ink">
                          {x.person.name}
                        </PersonLink>
                        {x.state && x.state !== "active" && (
                          <Badge tone={x.state}>{x.state === "gone" ? "Gone" : "Quiet"}</Badge>
                        )}
                      </span>
                      <span className="truncate t-small text-ink-3">
                        {mine.length === 1
                          ? `holds ${nameOf(mine[0]?.path ?? "")}`
                          : mine.length > 1
                            ? `holds ${many(mine.length, "file", "files")}`
                            : x.maintainer
                              ? "a Maintainer"
                              : "has changed them"}
                      </span>
                    </span>
                  </span>
                  <span className="w-10 text-end t-body text-ink tabular-nums">
                    {grouped(x.files)}
                  </span>
                  <span className="w-14 text-end t-body text-ink tabular-nums">
                    {grouped(x.commits)}
                  </span>
                  <span className="w-[84px] text-end t-small text-ink-3">{date(x.last)}</span>
                </div>
              );
            })}
          </Rows>
        </div>
      )}
    </div>
  );
}

function Leans({ c }: { c: Companion }) {
  const none = c.islands.length === 0 && c.gone.length === 0;
  return (
    <div className="flex flex-col gap-3">
      <SecHead title="Knowledge it leans on" sub="Code one person holds, or whose owner is Gone." />
      {none ? (
        <SectionState
          kind="clear"
          title="Nothing it leans on"
          text="No Knowledge Island and no file whose owner is Gone."
          minHeight={120}
        />
      ) : (
        <Rows>
          {c.islands.map((x) => (
            <div key={x.folder} className="flex items-start gap-3 py-2.5">
              <Badge tone="active">Island</Badge>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="t-body-m text-ink">{x.folder.replace(/\/$/, "")}</span>
                <span className="t-small text-ink-3">
                  {x.holder.name} holds it, with {many(x.commits, "commit", "commits")}.
                </span>
              </span>
              <span className="t-small text-ink-3">{many(x.files, "file", "files")}</span>
            </div>
          ))}
          {c.gone.map((x) => (
            <div key={x.path} className="flex items-start gap-3 py-2.5">
              <Badge tone={x.state}>{x.state === "gone" ? "Gone" : "Quiet"}</Badge>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <FileCell path={x.path} to={to.file(x.path)} />
                <span className="t-small text-ink-3">
                  {x.owner.name} wrote most of it. <Presence of={x.state} compactWord />
                </span>
              </span>
            </div>
          ))}
        </Rows>
      )}
      <p className="m-0 flex items-center gap-2 t-small text-ink-2">
        <FlaskConical size={14} className="text-ink-3" aria-hidden />
        {c.tests.changed_tests ? "Tests changed with the code" : "No test changed with the code"}
        {c.tests.commits > 0
          ? `, ${c.tests.usual ? "as" : "unlike"} in ${Math.round(c.tests.share * 100)}% of the author’s commits.`
          : "."}
      </p>
    </div>
  );
}

function Hotspots({ c, files }: { c: Companion; files: PullInsight["files"] }) {
  const changed = new Map(files.map((f) => [f.path, f]));
  return (
    <div className="flex w-full flex-col overflow-x-auto">
      <div className="min-w-[720px]">
        <div className="flex h-7 items-center gap-4 px-2 t-th text-ink-3">
          <span className="flex-1">File</span>
          <span className="w-14 text-end">Churn</span>
          <span className="w-24 text-end">Fix commits</span>
          <span className="w-28 text-end">Changed here</span>
          <span className="w-44">Main owner</span>
          <span className="w-24">Presence</span>
        </div>
        <Rows className="border-t border-rule">
          {c.hotspots.map((x) => {
            const f = changed.get(x.path);
            return (
              <div key={x.path} className="flex min-h-11 items-center gap-4 px-2">
                <span className="flex min-w-0 flex-1">
                  <FileCell path={x.path} to={to.file(x.path)} />
                </span>
                <span className="w-14 text-end t-body-m text-ink tabular-nums">
                  {grouped(x.churn)}
                </span>
                <span className="w-24 text-end t-body text-ink tabular-nums">
                  {grouped(x.fixes)}
                  <span className="ms-1 t-small text-ink-3">
                    {x.churn > 0 ? `${Math.round((x.fixes * 100) / x.churn)}%` : ""}
                  </span>
                </span>
                <span className="flex w-28 justify-end">
                  {f ? <Signed added={f.added} removed={f.removed} short /> : null}
                </span>
                <span className="flex w-44 min-w-0 items-center gap-2">
                  {x.owner && (
                    <>
                      <Avatar login={x.owner.person.login} name={x.owner.person.name} size={20} />
                      <PersonLink id={x.owner.person.id} className="truncate t-body text-ink">
                        {x.owner.person.name}
                      </PersonLink>
                      <span className="t-small text-ink-3">{Math.round(x.owner.share * 100)}%</span>
                    </>
                  )}
                </span>
                <span className="w-24">
                  {x.owner && <Presence of={x.owner.state} compactWord />}
                </span>
              </div>
            );
          })}
        </Rows>
      </div>
    </div>
  );
}

/** One pull request while it is read. */
export function PullSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-4 px-4 py-8 sm:px-sheet-pad">
        <Skel w={420} h={28} />
        <Skel w={360} h={14} />
        <div className="flex gap-6">
          {Array.from({ length: 5 }, (_, i) => (
            <Skel key={i} w={140} h={40} />
          ))}
        </div>
      </div>
      <RuleH />
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger />
        <div className="flex-1">
          <SkelRows n={8} avatar={false} />
        </div>
      </div>
    </div>
  );
}
