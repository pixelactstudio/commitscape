import type { ReactNode } from "react";
import { GitCommitHorizontal, GitMerge, Lock } from "lucide-react";
import {
  cappedWords,
  groupWork,
  kindOf,
  monthName,
  periodWords,
  WORK_KINDS,
  workSummary,
  type Work,
  type WorkItem,
  type WorkKind,
} from "@commitscape/data";
import { compact, grouped } from "@commitscape/ui";
import { monthAnchor } from "./days";
import { Legend, ShareBar, Signed, Swatch, kindTone, repoTone } from "@commitscape/ui/sheet";

const SHORT: Record<WorkKind, string> = Object.fromEntries(
  WORK_KINDS.map((k) => [
    k.kind,
    k.kind === "feature"
      ? "Feature"
      : k.kind === "fix"
        ? "Fix"
        : k.kind === "refactor"
          ? "Refactor"
          : k.kind === "docs"
            ? "Docs"
            : k.kind === "test"
              ? "Test"
              : k.kind === "perf"
                ? "Performance"
                : k.kind === "chore"
                  ? "Chore"
                  : "Other",
  ]),
) as Record<WorkKind, string>;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** A Proof of Work as a document: what was shipped, its figures, its kinds of work, then month by month, repository by repository, each merged pull request and commit with its link. */
export function WorkDoc({
  work,
  name,
  eyebrow = "Proof of Work",
  note,
  empty,
}: {
  work: Work;
  name: string;
  eyebrow?: ReactNode;
  note?: ReactNode;
  empty?: ReactNode;
}) {
  const summary = workSummary(work.items);
  const t = summary.totals;
  const months = groupWork(work.items);
  const capped = cappedWords(work.capped);
  return (
    <article className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <span className="t-small-m text-brand-600">{eyebrow}</span>
        <h2 className="m-0 t-display text-ink">What {name} shipped</h2>
        <p className="m-0 t-body text-ink-2">
          {periodWords(work.from, work.to)}
          {work.filter ? `, in ${work.filter}` : ""}, from GitHub
          {work.scope === "self" ? ", your private work included" : ""}.
        </p>
      </header>
      <div className="flex flex-col gap-4 border-t border-rule pt-5">
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          <Figure
            value={grouped(t.prs)}
            label={t.prs === 1 ? "pull request merged" : "pull requests merged"}
          />
          <Figure value={grouped(t.commits)} label={t.commits === 1 ? "commit" : "commits"} />
          <Figure
            value={grouped(t.repositories)}
            label={t.repositories === 1 ? "repository" : "repositories"}
          />
          {t.additions + t.deletions > 0 && (
            <div className="flex flex-col">
              <span className="t-figure-l tabular-nums">
                <span className="text-add">+{compact(t.additions)}</span>{" "}
                <span className="text-remove">−{compact(t.deletions)}</span>
              </span>
              <span className="t-small text-ink-3">lines added and removed</span>
            </div>
          )}
        </div>
        {summary.kinds.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-rule pt-4">
            <ShareBar
              parts={summary.kinds.map((k) => ({
                value: k.count,
                tone: kindTone(k.kind),
                label: `${k.short}: ${k.count}`,
              }))}
              height={8}
            />
            <Legend
              items={summary.kinds.map((k) => ({
                label: `${SHORT[k.kind]} ${grouped(k.count)}`,
                tone: kindTone(k.kind),
              }))}
            />
          </div>
        )}
      </div>
      {months.length === 0 ? (
        empty
      ) : (
        <div className="flex flex-col gap-8">
          {months.map((m) => {
            const items = m.repositories.flatMap((r) => r.items);
            const prs = items.filter((i) => i.kind === "pr").length;
            return (
              <section
                key={m.month}
                id={monthAnchor(m.month)}
                aria-label={monthName(m.month)}
                className="flex scroll-mt-20 flex-col gap-2"
              >
                <div className="flex items-baseline justify-between gap-3 border-b border-ink pb-2">
                  <h3 className="m-0 text-[20px] leading-7 font-semibold text-ink">
                    {monthName(m.month)}
                  </h3>
                  <span className="t-small text-ink-2">{counts(prs, items.length - prs)}</span>
                </div>
                {m.repositories.map((r) => {
                  const rp = r.items.filter((i) => i.kind === "pr").length;
                  const [owner = "", repo = r.repo] = r.repo.split("/");
                  if (r.repo === "")
                    return (
                      <div key="private" className="flex h-9 items-center gap-2 t-body">
                        <Lock size={12} aria-hidden className="text-ink-3" />
                        <span className="font-medium text-ink">Private repositories</span>
                        <span className="t-small text-ink-3">
                          {counts(rp, r.items.length - rp)}, not named
                        </span>
                      </div>
                    );
                  return (
                    <div key={r.repo} className="flex flex-col">
                      <div className="flex h-9 items-center gap-2 t-body">
                        <Swatch tone={repoTone(r.repo)} />
                        <span>
                          <span className="text-ink-3">{owner} / </span>
                          <span className="font-medium text-ink">{repo}</span>
                        </span>
                        {r.private && (
                          <Lock size={12} aria-label="Private" className="text-ink-3" />
                        )}
                        <span className="t-small text-ink-3">
                          {counts(rp, r.items.length - rp)}
                        </span>
                      </div>
                      <ul className="m-0 flex list-none flex-col p-0 [&>li+li]:border-t [&>li+li]:border-rule">
                        {r.items.map((i) => (
                          <Item key={`${i.kind}:${i.number ?? i.sha}:${i.url}`} item={i} />
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
      {(note || capped) && (
        <p className="m-0 t-small text-ink-3 text-pretty">
          {capped && <span>{capped} </span>}
          {note}
        </p>
      )}
    </article>
  );
}

function counts(prs: number, commits: number): string {
  return [
    prs > 0 ? `${grouped(prs)} merged` : null,
    commits > 0 ? `${grouped(commits)} ${commits === 1 ? "commit" : "commits"}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col">
      <span className="t-figure-l text-ink tabular-nums">{value}</span>
      <span className="t-small text-ink-3">{label}</span>
    </div>
  );
}

function Item({ item }: { item: WorkItem }) {
  const kind = kindOf(item.title);
  const Icon = item.kind === "pr" ? GitMerge : GitCommitHorizontal;
  return (
    <li className="flex gap-3 py-2.5 ps-0.5">
      <Icon
        size={16}
        strokeWidth={1.75}
        aria-hidden
        className={
          item.kind === "pr" ? "mt-0.5 shrink-0 text-brand-600" : "mt-0.5 shrink-0 text-ink-3"
        }
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="t-body-m text-ink no-underline hover:underline"
        >
          {item.title}
        </a>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 t-small">
          <span className="text-ink-3 tabular-nums">
            {item.kind === "pr" ? (
              `#${item.number}`
            ) : (
              <span className="t-mono">{item.sha?.slice(0, 7)}</span>
            )}
          </span>
          <span className="inline-flex items-center gap-1.5 text-ink-2">
            <Swatch tone={kindTone(kind)} />
            {SHORT[kind]}
          </span>
          {(item.additions !== null || item.deletions !== null) && (
            <Signed added={item.additions} removed={item.deletions} />
          )}
        </span>
      </div>
      <span className="shrink-0 t-small text-ink-3 tabular-nums">{day(item.at)}</span>
    </li>
  );
}
