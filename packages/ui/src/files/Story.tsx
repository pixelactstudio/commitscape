import type { ReactNode } from "react";
import { GitPullRequest } from "@untitledui/icons";
import type { Coupled, PersonRef, Presence as State } from "@commitscape/data";
import { Columns, SmallHill } from "../drawings";
import { count, num } from "../drawings/format";
import { Avatar } from "../ds/Avatar";
import { cx, ringInside } from "../ds/cx";
import { Fact } from "../ds/Fact";
import { Key } from "../ds/Key";
import { Person } from "../ds/Person";
import { Presence } from "../ds/Presence";
import { Pressable } from "../ds/Pressable";
import { WaitingPane } from "../ds/waiting";
import { BIG_COMMITS } from "./words";

export type Owner = {
  person: PersonRef;
  commits: number;
  state: State | null;
  you: boolean;
  href?: string;
};

export type StoryProps = {
  owners: {
    /** The main owner over the whole history, or null when nobody has a counted commit. */
    main: Owner | null;
    /** Who committed to it in the Window, most first. */
    rows: Owner[];
    total: number;
    others: number;
    big: { window: boolean; ever: boolean };
  } | null;
  span: string;
  coupled: (Coupled & { href?: string; onOpen?: () => void })[] | null;
  pulls: { number: number; title: string | null; state: string | null; href?: string }[] | null;
  history: {
    counts: number[];
    mine: number[] | null;
    start: string;
    per: "week" | "month";
    commits: number;
    yours: number | null;
  } | null;
  facts: { name: string; value: ReactNode; detail?: ReactNode }[];
  reviewers: { login: string; words: string; href?: string }[];
  /** Why part of the column is missing, said in its place. */
  note: string | null;
};

const SHOWN = 3;

function Section({
  title,
  note,
  children,
}: {
  title?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 p-6 max-sm:p-4">
      {title !== undefined && (
        <div className="flex flex-col gap-1">
          <h2 className="type-heading-16 text-primary">{title}</h2>
          {note !== undefined && <p className="type-small-13 text-secondary">{note}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

const ownerTitle = (main: Owner | null, ever: boolean) =>
  !main
    ? ever
      ? "It has no main owner"
      : "Nobody is its main owner"
    : main.you
      ? "You are its main owner"
      : `${main.person.name} is its main owner`;

function Owners({ owners, span }: { owners: NonNullable<StoryProps["owners"]>; span: string }) {
  const rows = owners.rows.slice(0, SHOWN);
  const top = Math.max(1, rows[0]?.commits ?? 0);
  return (
    <Section
      title={ownerTitle(owners.main, owners.big.ever)}
      note={
        !owners.main && owners.big.ever
          ? `Only ${BIG_COMMITS} ever touched it, and those are not counted.`
          : owners.main && rows[0]?.person.id !== owners.main.person.id
            ? `Commits ${span}. The main owner is told over the whole history.`
            : `Commits ${span}.`
      }
    >
      {rows.length === 0 ? (
        !owners.main && owners.big.ever && owners.big.window ? null : (
          <p className="type-small-13 text-tertiary">
            {owners.big.window
              ? `Only ${BIG_COMMITS} touched it ${span}.`
              : `Nobody committed to it ${span}.`}
          </p>
        )
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((o) => (
            <li key={o.person.id} className="flex flex-col gap-1.5">
              <span className="flex min-h-5 items-center gap-2 max-sm:min-h-11">
                <Person
                  name={o.person.name}
                  login={o.person.login}
                  who={o.you ? "you" : "somebody"}
                  size={20}
                  href={o.href}
                  className={cx("min-w-0 flex-1", o.you && "max-sm:[&_span]:text-you")}
                />
                {o.state && o.state !== "active" && <Presence state={o.state} />}
                <span className="type-body-14 text-secondary">
                  {num(o.commits)}
                  <span className="sm:sr-only"> {o.commits === 1 ? "commit" : "commits"}</span>
                </span>
              </span>
              <span
                aria-hidden
                className="h-1.5 overflow-hidden rounded-full bg-data-track sm:hidden"
              >
                <span
                  className={cx(
                    "block h-full rounded-full",
                    o.you ? "bg-data-you" : "bg-data-amount-5",
                  )}
                  style={{ width: `${(100 * o.commits) / top}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {owners.total > rows.length && (
        <p className="type-small-13 text-tertiary">
          {count(owners.total - rows.length, "other")} made {count(owners.others, "commit")}.
        </p>
      )}
    </Section>
  );
}

const share = (degree: number) => `${Math.round(degree * 100)}%`;

function Changes({ coupled }: { coupled: NonNullable<StoryProps["coupled"]> }) {
  return (
    <Section
      title="If you change it"
      note={
        coupled.length
          ? "These usually change in the same commit."
          : "It changes with no one file often enough to say."
      }
    >
      {coupled.length > 0 && (
        <ul className="flex flex-col gap-3">
          {coupled.slice(0, 4).map((c) => {
            const cut = c.path.lastIndexOf("/") + 1;
            const folder = c.path.slice(0, cut).split("/").filter(Boolean).slice(-2).join("/");
            return (
              <li key={c.path} className="relative flex flex-col gap-1.25">
                <span className="flex min-w-0 items-center gap-2 type-body-14">
                  <Pressable
                    href={c.href}
                    onClick={c.onOpen}
                    title={`${c.path}: in ${count(c.together, "commit")} together`}
                    className={cx(
                      "flex min-h-5 min-w-0 flex-1 cursor-pointer rounded-sm text-left no-underline after:absolute after:inset-0 hov:underline max-sm:min-h-8",
                      ringInside,
                    )}
                  >
                    {folder && (
                      <span className="min-w-0 truncate text-tertiary max-sm:hidden">
                        {folder}/
                      </span>
                    )}
                    <span className="max-w-full shrink-0 truncate text-primary">
                      {c.path.slice(cut)}
                    </span>
                  </Pressable>
                  <span className="shrink-0 text-secondary">{share(c.degree)}</span>
                </span>
                <span aria-hidden className="h-1 overflow-hidden rounded-full bg-data-track">
                  <span
                    className="block h-full rounded-full bg-data-amount-4"
                    style={{ width: share(c.degree) }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function Pulls({ pulls }: { pulls: NonNullable<StoryProps["pulls"]> }) {
  return (
    <Section title={`${count(pulls.length, "pull request")} changed it lately`}>
      <ul className="flex flex-col gap-3">
        {pulls.map((p) => (
          <li key={p.number} className="relative flex gap-2">
            <GitPullRequest size={16} className="mt-0.5 shrink-0 text-tertiary" aria-hidden />
            <span className="flex min-w-0 flex-col">
              <Pressable
                href={p.href}
                className={cx(
                  "truncate rounded-sm text-left type-body-14 text-primary no-underline after:absolute after:inset-0 hov:underline",
                  ringInside,
                )}
              >
                {p.title ?? `Pull request #${p.number}`}
              </Pressable>
              <span className="type-small-13 text-tertiary">
                {[p.title && p.title !== `Pull request #${p.number}` && `#${p.number}`, p.state]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function History({ history, span }: { history: NonNullable<StoryProps["history"]>; span: string }) {
  const title = `${count(history.commits, "commit")} ${span}`;
  return (
    <Section title={title}>
      {history.commits > 0 &&
        (history.per === "week" ? (
          <Columns
            weeks={history.counts}
            mine={history.mine ?? undefined}
            start={history.start}
            label={`${title}, week by week`}
            height={44}
            still
          />
        ) : (
          <SmallHill
            days={history.counts}
            mine={history.mine ?? undefined}
            per="month"
            label={`${title}, month by month`}
            still
          />
        ))}
      {history.yours !== null && history.commits > 0 && (
        <div className="flex gap-4">
          <Key tone="amount">Everybody</Key>
          <Key tone="you">
            You, {Math.round((history.yours / history.commits) * 100)}% of all commits
          </Key>
        </div>
      )}
    </Section>
  );
}

/** What stands beside a file: its owner, what changes with it, the pull requests and commits that changed it, and a few facts. */
export function Story(p: StoryProps) {
  return (
    <div className="flex flex-col divide-y divide-line-default">
      {p.note && (
        <p role="status" className="p-6 type-small-13 text-secondary max-sm:p-4">
          {p.note}
        </p>
      )}
      {p.owners && <Owners owners={p.owners} span={p.span} />}
      {p.coupled && <Changes coupled={p.coupled} />}
      {p.pulls && p.pulls.length > 0 && <Pulls pulls={p.pulls} />}
      {p.history && <History history={p.history} span={p.span} />}
      {p.facts.length > 0 && (
        <Section>
          <dl className="flex flex-col gap-3">
            {p.facts.map((f) => (
              <Fact key={f.name} {...f} />
            ))}
          </dl>
        </Section>
      )}
      {p.reviewers.length > 0 && (
        <Section title="Who reviews it" note="Review comments in the last year.">
          <ul className="flex flex-col gap-2">
            {p.reviewers.map((r) => (
              <li key={r.login} className="flex min-h-5 items-center gap-2">
                <Avatar login={r.login} name={r.login} size={20} />
                <Pressable
                  href={r.href}
                  className={cx(
                    "min-w-0 flex-1 truncate rounded-sm text-left type-body-14 text-primary no-underline hov:underline",
                    ringInside,
                  )}
                >
                  {r.login}
                </Pressable>
                <span className="type-small-13 text-tertiary">{r.words}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** What stands beside a file while it is read: one pane of the column's usual height, so the sections come in at once. */
export function StoryWaiting() {
  return (
    <WaitingPane height={760} rows={8} shape="two" words="Reading what stands beside the file" />
  );
}
