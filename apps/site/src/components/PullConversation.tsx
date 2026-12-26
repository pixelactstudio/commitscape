import type { ReactNode } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowUpRight, Check, XClose } from "@untitledui/icons";
import type { PullConversation as Thread } from "@commitscape/data";
import { failureOf } from "@commitscape/ui/arriving";
import { date, many, plainMarkdown, Prose } from "@commitscape/ui";
import { Avatar, Button, IconButton, SkeletonRow, useReportClock } from "@commitscape/ui/ds";
import { Section } from "#/components/Boundary";
import { pullConversationQuery } from "#/lib/queries";

type Entry = {
  key: string;
  login: string | null;
  at: string | null;
  note: string;
  mark?: ReactNode;
  body: string;
  url: string | null;
};

const seconds = (iso: string | null): number => (iso ? Math.floor(Date.parse(iso) / 1000) : 0);

const dayOf = (iso: string | null, offset: number): string =>
  iso ? date(seconds(iso), offset) : "";

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

const VERDICT: Record<string, { note: string; mark?: ReactNode }> = {
  APPROVED: {
    note: "approved it",
    mark: <Check size={16} className="text-secondary" aria-hidden />,
  },
  CHANGES_REQUESTED: {
    note: "asked for changes",
    mark: <XClose size={16} className="text-act" aria-hidden />,
  },
  COMMENTED: { note: "reviewed" },
  DISMISSED: { note: "had a review dismissed" },
};

function entriesOf(c: Thread): Entry[] {
  const reviews: Entry[] = c.reviews
    .filter((r) => r.body.trim() !== "" || r.state !== "COMMENTED")
    .map((r) => ({
      key: `r${r.id}`,
      login: r.login,
      at: r.at,
      note: VERDICT[r.state]?.note ?? r.state.toLowerCase(),
      mark: VERDICT[r.state]?.mark,
      body: r.body,
      url: r.url || null,
    }));
  const comments: Entry[] = c.comments.map((m) => ({
    key: `c${m.id}`,
    login: m.login,
    at: m.at,
    note: "commented",
    body: m.body,
    url: m.url || null,
  }));
  return [...reviews, ...comments].sort((a, b) => seconds(a.at) - seconds(b.at));
}

function Item({
  login,
  at,
  note,
  mark,
  url,
  children,
}: Omit<Entry, "key" | "body"> & { children?: ReactNode }) {
  const { offset } = useReportClock();
  return (
    <li className="flex min-w-0 gap-3 border-b border-line-subtle py-3 last:border-b-0">
      <Avatar login={login} name={login ?? "someone"} size={24} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="type-body-14-medium text-primary">{login ?? "someone"}</span>
          {mark}
          <span className="type-body-14 text-secondary">{note}</span>
          <time className="ms-auto type-small-13 text-tertiary" dateTime={at ?? undefined}>
            {dayOf(at, offset)}
          </time>
          {url && (
            <IconButton
              icon={ArrowUpRight}
              label="Open this on GitHub"
              size="xs"
              href={url}
              {...NEW_TAB}
            />
          )}
        </div>
        {children}
      </div>
    </li>
  );
}

function firstWords(body: string): string {
  return (
    plainMarkdown(body)
      .split(/\n\s*\n/)
      .map((p) =>
        p
          .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
          .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/[`*~]+/g, "")
          .replace(/^[#>\-*\s]+/, "")
          .replace(/\s+/g, " ")
          .trim(),
      )
      .find((p) => p !== "" && !p.startsWith("<")) ?? ""
  );
}

type Of = { owner: string; repo: string; number: number };

function Description({ owner, repo, number }: Of) {
  const { data: c } = useSuspenseQuery(pullConversationQuery(owner, repo, number));
  const words = firstWords(c.body);
  return words ? <p className="line-clamp-3">{words}</p> : null;
}

function Talk({ owner, repo, number }: Of) {
  const { data: c } = useSuspenseQuery(pullConversationQuery(owner, repo, number));
  const entries = entriesOf(c);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ol className="m-0 list-none p-0">
        <Item login={c.login} at={c.at} note="opened this" url={c.url}>
          {c.body.trim() === "" ? (
            <p className="m-0 type-small-13 text-tertiary">No description.</p>
          ) : (
            <Prose text={c.body} className="max-w-170" />
          )}
        </Item>
        {entries.map(({ key, body, ...e }) => (
          <Item key={key} {...e}>
            {body.trim() !== "" && <Prose text={body} className="max-w-170" />}
          </Item>
        ))}
      </ol>
      <p className="m-0 type-small-13 text-pretty text-tertiary">
        {entries.length === 0 ? "Nobody has commented or reviewed it yet. " : ""}
        {many(c.comments.length, "comment", "comments")} and{" "}
        {many(c.reviews.length, "review", "reviews")}, read from GitHub with your own token; notes
        on single lines of the diff are on GitHub.
      </p>
    </div>
  );
}

/** A pull request's words from GitHub, read with the signed-in person's own token: the first of its description under the title, or all that was said, with a sign-in prompt in its place for people signed out. */
export function PullConversation({ part, ...of }: Of & { part: "description" | "talk" }) {
  if (part === "description")
    return (
      <Section quiet fallback={null}>
        <Description {...of} />
      </Section>
    );
  return (
    <Section
      fallback={
        <div aria-busy="true" aria-label="Loading the conversation">
          <SkeletonRow shape="two" />
          <SkeletonRow shape="two" />
        </div>
      }
      error={(error, retry) => (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="m-0 type-body-14 text-secondary">{failureOf(error).words}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
    >
      <Talk {...of} />
    </Section>
  );
}
