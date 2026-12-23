import type { ReactNode } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, XClose } from "@untitledui/icons";
import type { PullAsked, PullInsight, PullReviewState, PullRow } from "@commitscape/data";
import { Avatar, Button, Checks, IconButton, Person, Presence, Size, SkeletonRow } from "../ds";
import { grouped, many, tight } from "../format";
import { checksOf } from "./board";
import { foldersOf, namesOf, reviewNotes } from "./insight";
import { NEW_TAB, type PullLinks } from "./links";
import { Notes } from "./Notes";
import { ago, briefly, capital } from "./time";

export type PeekPull = PullRow & {
  asked?: PullAsked[];
  checks?: string | null;
  checkCounts?: { passed: number; failed: number; running: number; total: number } | null;
};

const SAID: Record<PullReviewState, string> = {
  approved: "approved",
  changes_requested: "asked for changes",
  commented: "commented",
  dismissed: "review dismissed",
};

const FOLDERS_SHOWN = 3;
const HOLDERS_SHOWN = 3;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-line-default px-6 pt-5 pb-5.5">
      <h3 className="type-heading-16 text-primary">{title}</h3>
      {children}
    </section>
  );
}

/** A person as the list knows them: their GitHub login, and their name where the files say it. */
export function Who({
  login,
  name,
  you,
  detail,
}: {
  login: string | null;
  name?: string | undefined;
  you: string | null;
  detail?: ReactNode;
}) {
  const mine = !!login && !!you && login.toLowerCase() === you.toLowerCase();
  return (
    <div className="flex items-center gap-3">
      <Person
        name={name ?? login ?? "someone"}
        login={login}
        who={mine ? "you" : "somebody"}
        size={20}
        className="flex-1"
      />
      {detail !== undefined && (
        <span className="shrink-0 type-small-13 text-secondary">{detail}</span>
      )}
    </div>
  );
}

export function reviewersRows(pull: PeekPull, now: number): { login: string; words: string }[] {
  const reviewed = new Map(
    pull.reviewers.map((login, i) => [login.toLowerCase(), pull.reviewStates?.[i] ?? null]),
  );
  const asked = (pull.asked ?? []).filter((a) => !reviewed.has(a.login.toLowerCase()));
  return [
    ...asked.map((a) => ({
      login: a.login,
      words: a.at === null ? "asked" : `asked ${ago(now, a.at)}`,
    })),
    ...pull.reviewers.map((login) => {
      const state = reviewed.get(login.toLowerCase());
      return { login, words: state ? SAID[state] : "reviewed" };
    }),
  ];
}

export type PeekProps = {
  pull: PeekPull;
  insight: PullInsight | null | undefined;
  failed?: boolean;
  usual?: number | null | undefined;
  you: string | null;
  now: number;
  links: PullLinks;
  onPrevious?: (() => void) | undefined;
  onNext?: (() => void) | undefined;
  onClose: () => void;
};

/** The chosen pull request beside the list: what to know before a review, who reviews it, what it changes and who looks after those files. */
export function Peek({
  pull,
  insight,
  failed,
  usual,
  you,
  now,
  links,
  onPrevious,
  onNext,
  onClose,
}: PeekProps) {
  const names = namesOf(insight);
  const nameOf = (login: string | null) => (login ? names.get(login.toLowerCase()) : undefined);
  const author = nameOf(pull.author) ?? pull.author ?? "Someone";
  const checks = checksOf(pull);
  const lines = pull.additions + pull.deletions;
  const ended =
    pull.state === "merged" && pull.mergedAt
      ? `, merged ${ago(now, pull.mergedAt)}`
      : pull.state === "closed" && pull.closedAt
        ? `, closed ${ago(now, pull.closedAt)}`
        : "";
  const verb = `opened it ${ago(now, pull.createdAt)}${ended}`;
  const reviewers = reviewersRows(pull, now);
  const notes = insight
    ? reviewNotes({ insight, you }).filter((n) => !(n.key === "tests" && n.level === "note"))
    : [];
  const folders = insight
    ? foldersOf(insight, you).sort((a, b) => b.added + b.removed - (a.added + a.removed))
    : [];
  const widest = Math.max(1, ...folders.map((f) => f.added + f.removed));
  const holders = (insight?.holders ?? []).filter((h) => h.files > 0);
  return (
    <div className="flex flex-col">
      <div className="flex h-13 items-center gap-1 pr-3 pl-6">
        <span className="flex-1 type-body-14 text-secondary">#{pull.number}</span>
        <IconButton
          icon={ChevronUp}
          label="The one before"
          size="xs"
          onClick={onPrevious}
          disabled={!onPrevious}
        />
        <IconButton
          icon={ChevronDown}
          label="The next one"
          size="xs"
          onClick={onNext}
          disabled={!onNext}
        />
        <IconButton icon={XClose} label="Close the panel" size="xs" onClick={onClose} />
      </div>
      <div className="flex flex-col gap-3 px-6 pb-6">
        <h2 className="line-clamp-4 type-heading-20 text-primary">{pull.title}</h2>
        <p className="flex items-start gap-2 type-body-14 text-secondary">
          <Avatar name={author} login={pull.author} size={20} />
          <span className="min-w-0">
            {author} {verb}
            {pull.base ? `, into ${pull.base}` : ""}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-4">
          {pull.state === "open" && <Checks state={checks.state} words={checks.words} />}
          <span className="flex items-center gap-2 type-small-13 text-secondary">
            <Size lines={lines} />
            {tight(lines)} lines
          </span>
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          {pull.state === "open" ? (
            <Button
              variant="primary"
              href={`${links.github}/pull/${pull.number}`}
              trailing={ArrowUpRight}
              {...NEW_TAB}
            >
              Review on GitHub
            </Button>
          ) : (
            <Button
              href={`${links.github}/pull/${pull.number}`}
              trailing={ArrowUpRight}
              {...NEW_TAB}
            >
              On GitHub
            </Button>
          )}
          <Button href={links.pull(pull.number)}>Open the page</Button>
        </div>
      </div>
      {failed ? (
        <Part title="Before you review">
          <p className="type-small-13 text-secondary">What it changes could not be read.</p>
        </Part>
      ) : !insight ? (
        <div className="border-t border-line-default" aria-busy="true" aria-label="Loading">
          <SkeletonRow shape="two" />
          <SkeletonRow shape="two" />
          <SkeletonRow />
        </div>
      ) : (
        <>
          {notes.length > 0 && (
            <Part title="Before you review">
              <Notes notes={notes} />
            </Part>
          )}
        </>
      )}
      {(reviewers.length > 0 || pull.state === "open") && (
        <Part title="Who reviews it">
          <div className="flex flex-col gap-2.5">
            {reviewers.length === 0 ? (
              <p className="type-small-13 text-secondary">Nobody is asked, and nobody has.</p>
            ) : (
              reviewers.map((r) => (
                <Who
                  key={r.login}
                  login={r.login}
                  name={nameOf(r.login)}
                  you={you}
                  detail={r.words}
                />
              ))
            )}
          </div>
          {usual !== null && usual !== undefined && (
            <p className="type-small-13 text-tertiary">
              First reviews here come in {briefly(usual)}, by the median.
            </p>
          )}
        </Part>
      )}
      {folders.length > 0 && insight && (
        <Part title="What it changes">
          <p className="type-small-13 text-secondary">
            {many(insight.filesTotal || insight.files.length, "file", "files")} in{" "}
            {many(folders.length, "folder", "folders")}
          </p>
          <ul className="flex flex-col gap-2.5">
            {folders.slice(0, FOLDERS_SHOWN).map((f) => (
              <li key={f.folder} className="flex flex-col gap-1.25">
                <div className="flex items-baseline gap-2">
                  <span
                    dir="rtl"
                    className="min-w-0 flex-1 truncate text-left type-body-14 text-primary"
                  >
                    <bdi>{f.folder || "the root"}</bdi>
                  </span>
                  <span className="shrink-0 type-small-13 text-tertiary">
                    {many(f.files.length, "file", "files")}
                  </span>
                  <span className="shrink-0 type-small-13 text-primary">+{grouped(f.added)}</span>
                  <span className="shrink-0 type-small-13 text-secondary">
                    −{grouped(f.removed)}
                  </span>
                </div>
                <div aria-hidden className="flex h-1 gap-0.5">
                  <span
                    className="block rounded-[1px] bg-data-amount-4"
                    style={{ width: `max(2px, ${(f.added / widest) * 100}%)` }}
                  />
                  <span
                    className="block rounded-[1px] bg-data-rest"
                    style={{ width: `max(2px, ${(f.removed / widest) * 100}%)` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          {folders.length > FOLDERS_SHOWN && (
            <p className="type-small-13 text-secondary">
              {many(folders.length - FOLDERS_SHOWN, "more folder", "more folders")}
            </p>
          )}
        </Part>
      )}
      {holders.length > 0 && (
        <Part title="Who looks after these files">
          <ul className="flex flex-col gap-2.5">
            {holders.slice(0, HOLDERS_SHOWN).map((h) => (
              <li key={h.person.id} className="flex items-center gap-3">
                <Person
                  name={h.person.name}
                  login={h.person.login}
                  who={
                    !!you && h.person.login?.toLowerCase() === you.toLowerCase()
                      ? "you"
                      : "somebody"
                  }
                  size={20}
                  className="flex-1"
                />
                {h.state && <Presence state={h.state} />}
                <span className="w-9 shrink-0 text-right type-body-14 text-primary">
                  {grouped(h.files)}
                </span>
              </li>
            ))}
          </ul>
          <p className="type-small-13 text-secondary">
            {holders.length > HOLDERS_SHOWN
              ? `${capital(many(holders.length - HOLDERS_SHOWN, "more person looks", "more people look"))} after the rest`
              : "Files, by who changed each one most."}
          </p>
        </Part>
      )}
    </div>
  );
}
