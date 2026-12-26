import { useState, type ReactNode } from "react";
import { Button, type Icon } from "../ds/Button";
import { CommitRow } from "../ds/CommitRow";
import { WaitingPane } from "../ds/waiting";
import { count, num } from "../drawings/format";
import { ageOf } from "../code/data";
import { useReportClock } from "../ds/now";

/** What stands where a file's text would, and why: a mark, a title, one line and what can be done. */
export function Plain({
  icon: Mark,
  title,
  children,
  actions,
  failed = false,
}: {
  icon: Icon;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  failed?: boolean;
}) {
  return (
    <div
      role={failed ? "alert" : "status"}
      className="flex min-h-88 flex-col items-center justify-center gap-3 px-6 py-10 text-center"
    >
      <Mark size={20} className={failed ? "text-act" : "text-tertiary"} aria-hidden />
      <span className="flex max-w-md flex-col items-center gap-1">
        <span className="type-heading-16 text-primary">{title}</span>
        {children && <span className="type-body-14 text-secondary text-pretty">{children}</span>}
      </span>
      {actions && <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** A picture at HEAD, on a ground that shows what it leaves clear. */
export function Picture({ src, alt }: { src: string; alt: string }) {
  const [size, setSize] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <div role="alert" className="flex min-h-88 items-center justify-center px-6">
        <span className="type-body-14 text-secondary">The picture could not be loaded.</span>
      </div>
    );
  return (
    <figure className="m-0 flex min-h-88 flex-col items-center justify-center gap-3 p-6">
      <div
        className="grid max-w-full place-items-center rounded-md border border-line-default p-4"
        style={{
          colorScheme: "light",
          background: "repeating-conic-gradient(#0000000d 0 25%, #fff 0 50%) 0 0 / 16px 16px",
        }}
      >
        <img
          src={src}
          alt={alt}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) =>
            setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight} px`)
          }
          onError={() => setFailed(true)}
          className="block h-auto max-h-[min(60dvh,40rem)] max-w-full object-contain"
        />
      </div>
      <figcaption className="h-5 type-small-13 text-tertiary">{size ?? ""}</figcaption>
    </figure>
  );
}

export type HistoryCommit = {
  sha: string;
  subject: string;
  author: { name: string; login: string | null };
  at: number;
  pull: number | null;
  added: number | null;
  removed: number | null;
  href?: string;
  onOpen?: () => void;
};

export type FileHistoryProps = {
  commits: HistoryCommit[] | null;
  total: number;
  /** How many of them changed very many files at once, which other counts leave out. */
  uncounted?: number;
  now: number;
  failed: (() => void) | null;
  more: (() => void) | null;
  loadingMore: boolean;
  /** The commits of the repository narrowed to this file. */
  allHref: string | null;
};

/** Every commit that changed a file, newest first. */
export function FileHistory(p: FileHistoryProps) {
  const { offset } = useReportClock();
  if (p.failed)
    return (
      <div role="alert" className="flex items-center gap-4 p-6">
        <span className="type-body-14 text-secondary">The history could not be read.</span>
        <Button onClick={p.failed}>Try again</Button>
      </div>
    );
  if (!p.commits) return <WaitingPane height={460} rows={10} words="Reading the history" />;
  return (
    <section aria-label="History" className="flex min-w-0 flex-col">
      <p className="border-b border-line-default px-6 py-3 type-small-13 text-secondary max-sm:px-4">
        {p.total === 0
          ? "No counted commit changed it."
          : `${count(p.total, "commit")} changed it, merges left out.`}
        {!!p.uncounted &&
          ` ${num(p.uncounted)} of them changed very many files at once, which other counts leave out.`}
      </p>
      <ul className="flex flex-col divide-y divide-line-subtle">
        {p.commits.map((c) => (
          <li key={c.sha}>
            <CommitRow
              title={c.subject}
              author={c.author}
              pull={c.pull}
              added={c.added}
              removed={c.removed}
              time={ageOf(c.at, p.now, offset)}
              href={c.href}
              onOpen={c.onOpen}
              className="max-sm:min-h-11 max-sm:pr-4 max-sm:pl-4"
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-4 p-6 max-sm:p-4">
        {p.more && (
          <Button onClick={p.more} loading={p.loadingMore}>
            Older commits
          </Button>
        )}
        {p.commits.length < p.total && (
          <span className="type-small-13 text-tertiary">
            {num(p.commits.length)} of {num(p.total)} shown
          </span>
        )}
        {p.allHref && (
          <Button variant="tertiary" href={p.allHref}>
            Open in Commits
          </Button>
        )}
      </div>
    </section>
  );
}
