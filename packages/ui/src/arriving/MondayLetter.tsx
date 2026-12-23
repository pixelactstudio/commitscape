import { AlertTriangle, GitPullRequest, UserX01 } from "@untitledui/icons";
import type { Monday, NeedItem } from "@commitscape/data";
import { Logo } from "../components/Logo";
import { Button } from "../ds/Button";
import { Command } from "../ds/Command";
import { cx, ringInside } from "../ds/cx";
import { Pressable } from "../ds/Pressable";
import { RepositoryTile } from "../ds/RepositoryTile";
import { waitHeadline, waitWords } from "./waitWords";

export type MondayFeed = {
  address: string | null;
  making: boolean;
  failed: string | null;
  onMake: () => void;
};

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

const day = (at: number) => DAY.format(new Date(at * 1000));

const count = (n: number, one: string, more = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;

const MARK: Record<NeedItem["kind"], typeof UserX01> = {
  review: GitPullRequest,
  changes: GitPullRequest,
  checks: AlertTriangle,
  approved: GitPullRequest,
  vulnerable: AlertTriangle,
  hotspot: UserX01,
};

const link = cx("rounded-sm text-primary underline underline-offset-4", ringInside);

/** A person's Monday as a letter: what waits, each with its one button, and last week in their repositories. */
export function MondayLetter({ monday, feed }: { monday: Monday; feed: MondayFeed }) {
  const waits = monday.waits.length + monday.waitsMore;
  const commits = monday.repositories.reduce((n, r) => n + r.commits, 0);
  const yours = monday.repositories.reduce((n, r) => n + r.yours, 0);
  return (
    <div className="mx-auto flex w-full max-w-150 flex-col gap-8 px-4 py-6 sm:my-8 sm:rounded-lg sm:border sm:border-line-default sm:bg-surface-sheet sm:p-10">
      <div className="flex items-center gap-2 type-body-14-medium text-primary">
        <Logo size={20} />
        commitscape
      </div>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 tabIndex={-1} className="type-title-28 text-primary outline-none">
            {waitHeadline(waits)}
          </h1>
          <p className="type-body-16 text-secondary">
            {waits === 0 ? "A quiet start to the week." : "Good to know before the week begins."}
          </p>
        </div>
        {monday.waits.map((item) => {
          const wait = waitWords(item);
          const Mark = MARK[item.kind];
          return (
            <div key={wait.key} className="flex gap-3 rounded-lg bg-surface-sunken p-4">
              <Mark size={20} aria-hidden className="mt-0.5 shrink-0 text-secondary" />
              <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <h2 className="max-w-full type-body-16-medium break-words text-primary">
                  {wait.title}
                </h2>
                <p className="type-small-13 text-secondary">{wait.reason}</p>
                <p className="type-small-13 break-all text-tertiary">{wait.repo}</p>
                <Button href={wait.action.href} className="mt-2 max-sm:h-11 max-sm:w-full">
                  {wait.action.label}
                </Button>
              </div>
            </div>
          );
        })}
        {monday.waitsMore > 0 && (
          <p className="type-body-14 text-secondary">
            <a href="/dashboard" className={link}>
              {`And ${monday.waitsMore} more on Home`}
            </a>
          </p>
        )}
      </div>
      <section className="flex flex-col gap-3">
        <h2 className="type-heading-16 text-primary">Last week in your repositories</h2>
        {monday.repositories.length === 0 ? (
          <p className="type-body-14 text-secondary">
            <a href="/repositories" className={link}>
              Pin a repository
            </a>{" "}
            to see its week here.
          </p>
        ) : (
          <>
            <p className="type-body-14 text-secondary">
              {`${day(monday.from)} to ${day(monday.to)}. ${count(commits, "commit")}, ${yours === 0 ? "none" : yours.toLocaleString("en-US")} of them yours.`}
            </p>
            <ul>
              {monday.repositories.map((r) => (
                <li key={`${r.owner}/${r.name}`} className="border-t border-line-default">
                  <Pressable
                    href={`/gh/${r.owner}/${r.name}`}
                    title={`${r.owner}/${r.name}`}
                    className={cx(
                      "flex min-h-15 items-center gap-3 py-2 no-underline hov:bg-surface-hover max-sm:items-start",
                      ringInside,
                    )}
                  >
                    <RepositoryTile weeks={[]} />
                    <span className="flex min-w-0 flex-1 flex-col gap-x-4 sm:flex-row sm:items-center sm:justify-between">
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate type-body-14-medium text-primary">{r.name}</span>
                        <span className="type-small-13 text-secondary">
                          {`${count(r.commits, "commit")} by ${count(r.people, "person", "people")}`}
                          {r.merged > 0 && `, ${r.merged} merged`}
                          {r.releases.length > 0 && `, released ${r.releases.join(", ")}`}
                        </span>
                      </span>
                      {r.yours > 0 && (
                        <span className="shrink-0 type-small-13 text-you">
                          {r.yours === 1 ? "1 commit is yours" : `${r.yours} commits are yours`}
                        </span>
                      )}
                    </span>
                  </Pressable>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <div className="flex flex-col items-start gap-3 border-t border-line-default pt-6">
        <p className="type-small-13 text-secondary">
          No mail is sent. This page holds your Monday, and a feed can bring it to your reader.
        </p>
        {feed.address ? (
          <Command text={feed.address} />
        ) : (
          <Button loading={feed.making} onClick={feed.onMake}>
            Get it as a feed
          </Button>
        )}
        {feed.failed && (
          <p role="alert" className="type-small-13 text-act">
            {feed.failed}
          </p>
        )}
        <p className="type-small-13 text-tertiary">
          The address opens this feed and nothing else. Stop it under{" "}
          <a href="/me" className={link}>
            Settings
          </a>
          .
        </p>
      </div>
    </div>
  );
}
