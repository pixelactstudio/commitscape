import { useMemo, type ReactNode } from "react";
import { Markdown, type MarkdownComponents } from "@astryxdesign/core/Markdown";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Check, ExternalLink, X } from "lucide-react";
import type { PullConversation as Thread } from "@commitscape/data";
import { many, plainMarkdown } from "@commitscape/ui";
import { Avatar, Badge, Rows, Skel, type Mark } from "@commitscape/ui/sheet";
import { Section } from "#/components/Boundary";
import { pullConversationQuery } from "#/lib/queries";

type Entry = {
  key: string;
  login: string | null;
  at: string | null;
  note: string;
  badge?: { tone: Mark; word: string; icon: ReactNode };
  body: string;
  url: string | null;
};

const seconds = (iso: string | null): number => (iso ? Math.floor(Date.parse(iso) / 1000) : 0);

const stamp = (iso: string | null): string =>
  iso ? new Date(iso).toISOString().slice(11, 16) : "";

const VERDICT: Record<string, { note: string; badge?: Entry["badge"] }> = {
  APPROVED: {
    note: "approved it",
    badge: {
      tone: "active",
      word: "Approved",
      icon: <Check size={12} strokeWidth={2.5} aria-hidden />,
    },
  },
  CHANGES_REQUESTED: {
    note: "asked for changes",
    badge: {
      tone: "quiet",
      word: "Changes requested",
      icon: <X size={12} strokeWidth={2.5} aria-hidden />,
    },
  },
  COMMENTED: { note: "reviewed" },
  DISMISSED: {
    note: "had a review dismissed",
    badge: { tone: "slate", word: "Dismissed", icon: null },
  },
};

function entriesOf(c: Thread): Entry[] {
  const reviews: Entry[] = c.reviews
    .filter((r) => r.body.trim() !== "" || r.state !== "COMMENTED")
    .map((r) => ({
      key: `r${r.id}`,
      login: r.login,
      at: r.at,
      note: VERDICT[r.state]?.note ?? r.state.toLowerCase(),
      badge: VERDICT[r.state]?.badge,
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

const COMPONENTS: Partial<MarkdownComponents> = {
  link: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-link">
      {children}
    </a>
  ),
  image: ({ src, alt }) => (
    <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="inline-link">
      {alt ? `[${alt}]` : "[picture]"}
    </a>
  ),
};

function Body({ text }: { text: string }) {
  const source = useMemo(() => plainMarkdown(text).trim(), [text]);
  return (
    <div className="min-w-0 t-body text-ink [overflow-wrap:anywhere] [&_p]:m-0 [&_p+p]:mt-2">
      <Markdown headingLevelStart={4} components={COMPONENTS} autolink="gfm">
        {source}
      </Markdown>
    </div>
  );
}

function Item({
  login,
  at,
  note,
  badge,
  url,
  children,
}: {
  login: string | null;
  at: string | null;
  note: string;
  badge?: Entry["badge"];
  url: string | null;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 gap-3 py-3">
      <Avatar login={login} name={login ?? "someone"} size={24} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="t-body-m text-ink">{login ?? "someone"}</span>
          <span className="t-body text-ink-2">{note}</span>
          {badge && (
            <Badge tone={badge.tone}>
              {badge.icon}
              {badge.word}
            </Badge>
          )}
          <time
            className="ms-auto t-small text-ink-3 tabular-nums"
            dateTime={at ?? undefined}
            title={at ?? undefined}
          >
            {stamp(at)}
          </time>
          {url && (
            <a
              className="grid size-6 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open this on GitHub"
              title="Open this on GitHub"
            >
              <ExternalLink size={12} aria-hidden />
            </a>
          )}
        </div>
        {children}
      </div>
    </li>
  );
}

function Read({ owner, repo, number }: { owner: string; repo: string; number: number }) {
  const { data: c } = useSuspenseQuery(pullConversationQuery(owner, repo, number));
  const entries = entriesOf(c);
  return (
    <section aria-label="Conversation" className="flex min-w-0 flex-col gap-2">
      <ol className="m-0 list-none p-0">
        <Rows>
          <Item login={c.login} at={c.at} note="opened this" url={c.url}>
            {c.body.trim() === "" ? (
              <p className="m-0 t-small text-ink-3">No description.</p>
            ) : (
              <Body text={c.body} />
            )}
          </Item>
          {entries.map((e) => (
            <Item key={e.key} login={e.login} at={e.at} note={e.note} badge={e.badge} url={e.url}>
              {e.body.trim() !== "" && <Body text={e.body} />}
            </Item>
          ))}
        </Rows>
      </ol>
      <p className="m-0 t-small text-ink-3 text-pretty">
        {entries.length === 0 ? "Nobody has commented or reviewed it yet. " : ""}
        {many(c.comments.length, "comment", "comments")} and{" "}
        {many(c.reviews.length, "review", "reviews")}, read from GitHub with your own token; notes
        on single lines of the diff are on GitHub.
      </p>
    </section>
  );
}

/** A pull request's description, comments and reviews in the order they came, from GitHub with the signed-in person's own token; a sign-in prompt in their place for people signed out. */
export function PullConversation({
  owner,
  repo,
  number,
}: {
  owner: string;
  repo: string;
  number: number;
}) {
  return (
    <Section
      fallback={
        <div
          className="flex flex-col gap-4 py-3"
          aria-busy="true"
          aria-label="Loading the conversation"
        >
          {[0, 1].map((i) => (
            <div key={i} className="flex gap-3">
              <Skel w={24} h={24} round />
              <div className="flex flex-1 flex-col gap-2">
                <Skel w="40%" h={12} />
                <Skel h={12} />
              </div>
            </div>
          ))}
        </div>
      }
    >
      <Read owner={owner} repo={repo} number={number} />
    </Section>
  );
}
