import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronRight } from "@untitledui/icons";
import { languageOf, type PullFile, type PullFileNote } from "@commitscape/data";
import { Prose } from "../code/Prose";
import { firstLines, patchRows } from "../commits/patch";
import {
  Button,
  ChangeMark,
  CodeFold,
  CodeLine,
  cx,
  Pressable,
  ringInside,
  Spinner,
  useReportClock,
  WaitingPane,
} from "../ds";
import { date, grouped, many } from "../format";
import { highlight, slotClass, type Marked } from "../git/highlight";
import {
  anchorsOf,
  changeAnchor,
  foldOf,
  MOST_LINES,
  textOf,
  threadsOf,
  type Thread,
} from "./changes";
import { NEW_TAB } from "./links";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

const seconds = (iso: string): number => Math.floor(Date.parse(iso) / 1000) || 0;

export type ChangesMore = { has: boolean; loading: boolean; load: () => void };

export type ChangesViewProps = {
  files: PullFile[];
  notes: PullFileNote[];
  total: number | null;
  added: number;
  removed: number;
  signedIn: boolean;
  loading: boolean;
  failed: string | null;
  more: ChangesMore;
  github: string;
  fileHref: (path: string) => string | undefined;
  onRetry: () => void;
  onSignIn?: (() => void) | undefined;
};

function Note({ n }: { n: PullFileNote }) {
  const { offset } = useReportClock();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 type-small-13 text-secondary">
        <span className="type-body-14-medium text-primary">{n.login ?? "someone"}</span>
        <time dateTime={n.at}>{date(seconds(n.at), offset)}</time>
        {n.url && (
          <a
            href={n.url}
            {...NEW_TAB}
            className={cx("ms-auto text-secondary no-underline hov:text-primary", ringInside)}
          >
            On GitHub
          </a>
        )}
      </div>
      <Prose text={n.body} className="max-w-170" />
    </div>
  );
}

function ThreadBox({ t }: { t: Thread }) {
  return (
    <div className="sticky left-0 w-[min(100%,56rem)] min-w-0 border-y border-line-subtle bg-surface-sunken">
      <div className="flex flex-col gap-3 px-6 py-3 max-sm:px-4">
        {[t.root, ...t.replies].map((n) => (
          <Note key={n.id} n={n} />
        ))}
      </div>
    </div>
  );
}

function Lines({ file, threads }: { file: PullFile; threads: Thread[] }) {
  const rows = useMemo(() => (file.patch ? patchRows(file.patch) : []), [file.patch]);
  const [whole, setWhole] = useState(false);
  const [marked, setMarked] = useState<Marked | null>(null);
  const shown = useMemo(() => firstLines(rows, whole ? rows.length : MOST_LINES), [rows, whole]);
  const placed = useMemo(() => anchorsOf(rows, threads), [rows, threads]);
  useEffect(() => {
    if (rows.length === 0) return;
    let current = true;
    void highlight(textOf(rows), languageOf(file.path)).then((value) => {
      if (current) setMarked(value);
    });
    return () => {
      current = false;
    };
  }, [rows, file.path]);
  const at: number[] = [];
  let line = 0;
  for (const r of rows) at.push(r.type === "line" ? line++ : -1);
  return (
    <div className="overflow-x-auto border-t border-line-default py-3 max-sm:py-2">
      <div className="min-w-max">
        {shown.rows.map((r, i) => {
          const found = placed.at.get(i);
          return r.type === "gap" ? (
            <CodeFold key={r.key} lines={r.lines} />
          ) : (
            <div key={i}>
              <CodeLine
                kind={r.kind}
                oldNumber={r.old}
                newNumber={r.new}
                className="max-sm:[&>span:nth-child(-n+2)]:hidden"
              >
                {marked?.lines[at[i] ?? -1]
                  ? marked.lines[at[i] ?? -1]?.map(([text, slot], j) =>
                      slot ? (
                        <span key={j} className={slotClass(slot)}>
                          {text}
                        </span>
                      ) : (
                        text
                      ),
                    )
                  : r.text || " "}
              </CodeLine>
              {found?.map((t) => (
                <ThreadBox key={t.root.id} t={t} />
              ))}
            </div>
          );
        })}
        {shown.rest > 0 && (
          <CodeFold
            onOpen={() => setWhole(true)}
            label={`The rest of this file, ${many(shown.added, "more added", "more added")} and ${many(shown.removed, "removed", "removed")}`}
          />
        )}
        {placed.loose.length > 0 && (
          <div className="flex flex-col">
            <p className="sticky left-0 px-6 py-2 type-small-13 text-tertiary max-sm:px-4">
              Notes on lines that are no longer here
            </p>
            {placed.loose.map((t) => (
              <ThreadBox key={t.root.id} t={t} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Section({
  file,
  index,
  open,
  onToggle,
  threads,
  href,
}: {
  file: PullFile;
  index: number;
  open: boolean;
  onToggle: () => void;
  threads: Thread[];
  href: string | undefined;
}) {
  const fold = useMemo(() => foldOf(file), [file]);
  const cut = file.path.lastIndexOf("/") + 1;
  const hasLines = file.patch !== null;
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <section
      id={changeAnchor(index)}
      aria-label={file.path}
      className="min-w-0 scroll-mt-16 border-b border-line-default last:border-b-0"
    >
      <div className="flex min-h-12 items-center gap-2.5 py-1 pr-6 pl-4 max-sm:px-4">
        {hasLines ? (
          <Pressable
            onClick={onToggle}
            aria-expanded={open}
            aria-label={open ? `Fold ${file.path}` : `Show ${file.path}`}
            className={cx(
              "grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm",
              ringInside,
            )}
          >
            <Arrow size={16} className="text-tertiary" aria-hidden />
          </Pressable>
        ) : (
          <span aria-hidden className="size-6 shrink-0" />
        )}
        <Pressable
          href={href}
          onClick={href ? undefined : onToggle}
          title={file.path}
          className={cx(
            "flex min-w-0 flex-1 rounded-sm type-body-14 no-underline hov:underline",
            ringInside,
          )}
        >
          <span className="min-w-0 shrink-[999] truncate text-tertiary max-sm:hidden">
            {file.path.slice(0, cut)}
          </span>
          <span className="min-w-0 truncate type-body-14-medium text-primary">
            {file.path.slice(cut)}
          </span>
        </Pressable>
        {file.status === "added" && (
          <span className="shrink-0 type-small-13 text-secondary max-sm:hidden">New</span>
        )}
        {file.status === "removed" && (
          <span className="shrink-0 type-small-13 text-secondary max-sm:hidden">Deleted</span>
        )}
        <span className="flex shrink-0 items-center gap-2.5 max-sm:hidden">
          <ChangeMark added={file.added} removed={file.removed} />
          <span className="w-10 text-right type-small-13 text-primary">+{grouped(file.added)}</span>
          <span className="w-10 text-right type-small-13 text-tertiary">
            −{grouped(file.removed)}
          </span>
        </span>
      </div>
      {!open && fold.word && (
        <p className="px-6 pb-3 pl-12.5 type-small-13 text-secondary max-sm:px-4">{fold.word}</p>
      )}
      {open && hasLines && <Lines file={file} threads={threads} />}
    </section>
  );
}

function Index({
  files,
  total,
  added,
  removed,
}: Pick<ChangesViewProps, "files" | "total" | "added" | "removed">) {
  return (
    <nav aria-label="Files changed" className="flex flex-col gap-0.5 px-3 py-5 max-lg:hidden">
      <h3 className="px-3 pb-2 type-heading-16 text-primary">
        {many(total ?? files.length, "file", "files")}, +{grouped(added)} −{grouped(removed)}
      </h3>
      <ul className="flex flex-col gap-0.5">
        {files.map((f, i) => (
          <li key={f.path}>
            <a
              href={`#${changeAnchor(i)}`}
              title={f.path}
              className={cx(
                "flex flex-col gap-0.5 rounded-lg px-3 py-2 no-underline hov:bg-surface-hover",
                ringInside,
              )}
            >
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
                  {nameOf(f.path)}
                </span>
                <span className="shrink-0 type-small-13 text-primary">+{grouped(f.added)}</span>
                <span className="shrink-0 type-small-13 text-tertiary">−{grouped(f.removed)}</span>
              </span>
              <span className="truncate type-small-13 text-tertiary">
                {folderOf(f.path) || "Top folder"}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** What one pull request changes: its files with their lines, each foldable, a lockfile, a generated file or a very large one folded with a word, syntax in colour, and the notes of a review at their line. */
export function ChangesView({
  files,
  notes,
  total,
  added,
  removed,
  signedIn,
  loading,
  failed,
  more,
  github,
  fileHref,
  onRetry,
  onSignIn,
}: ChangesViewProps) {
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const foot = useRef<HTMLDivElement>(null);
  const threads = useMemo(
    () => new Map(files.map((f) => [f.path, threadsOf(notes, f.path)])),
    [files, notes],
  );
  const { has, loading: reading, load } = more;
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || files.length === 0) return;
    const there = document.getElementById(window.location.hash.slice(1));
    if (!there) return;
    arrived.current = true;
    there.scrollIntoView();
  }, [files.length]);
  useEffect(() => {
    const el = foot.current;
    if (!el || !has || reading || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && load(), {
      rootMargin: "1200px 0px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [has, reading, load, files.length]);
  if (!signedIn)
    return (
      <div className="flex flex-col items-start gap-4 px-6 py-8 max-sm:px-4">
        <h3 className="type-heading-20 text-primary">The lines are read with your own account</h3>
        <p className="max-w-150 type-body-14 text-secondary">
          GitHub gives the lines of a pull request to a person who is signed in. Sign in with GitHub
          to read them here, or read them on GitHub.
        </p>
        <div className="flex flex-wrap gap-2">
          {onSignIn && (
            <Button variant="primary" onClick={onSignIn}>
              Sign in with GitHub
            </Button>
          )}
          <Button href={`${github}/files`} trailing={ArrowUpRight} {...NEW_TAB}>
            Read them on GitHub
          </Button>
        </div>
      </div>
    );
  if (failed !== null && files.length === 0)
    return (
      <div role="alert" className="flex flex-col items-start gap-3 px-6 py-8 max-sm:px-4">
        <p className="max-w-150 type-body-14 text-secondary">{failed}</p>
        <div className="flex gap-2">
          <Button onClick={onRetry}>Try again</Button>
          <Button href={`${github}/files`} trailing={ArrowUpRight} {...NEW_TAB}>
            Read them on GitHub
          </Button>
        </div>
      </div>
    );
  if (loading && files.length === 0)
    return <WaitingPane height={420} rows={6} words="Reading what it changes from GitHub" />;
  if (files.length === 0)
    return <p className="px-6 py-8 type-body-14 text-secondary max-sm:px-4">It changes no file.</p>;
  return (
    <div className="flex min-w-0 flex-col lg:grid lg:grid-cols-[19.75rem_minmax(0,1fr)] lg:items-start">
      <div className="lg:sticky lg:top-13 lg:max-h-[calc(100dvh-4.5rem)] lg:self-start lg:overflow-y-auto lg:border-r lg:border-line-default">
        <Index files={files} total={total} added={added} removed={removed} />
      </div>
      <div className="code-view flex min-w-0 flex-col max-lg:border-t max-lg:border-line-default">
        <h3 className="px-6 py-3 type-heading-16 text-primary lg:hidden max-sm:px-4 max-sm:type-heading-20">
          {many(total ?? files.length, "file", "files")}, +{grouped(added)} −{grouped(removed)}
        </h3>
        {files.map((f, i) => (
          <Section
            key={f.path}
            file={f}
            index={i}
            open={opened[f.path] ?? !foldOf(f).folded}
            onToggle={() =>
              setOpened((o) => ({ ...o, [f.path]: !(o[f.path] ?? !foldOf(f).folded) }))
            }
            threads={threads.get(f.path) ?? []}
            href={fileHref(f.path)}
          />
        ))}
        <div ref={foot} className="flex min-h-13 items-center gap-3 px-6 py-2 max-sm:px-4">
          <span className="flex flex-1 items-center gap-2 type-small-13 text-tertiary">
            {total !== null && total > files.length
              ? `${grouped(files.length)} of ${grouped(total)} files`
              : many(files.length, "file", "files")}
            {reading && <Spinner size={14} />}
          </span>
          {has && !reading && (
            <Button onClick={load} className="max-sm:h-11">
              Show more files
            </Button>
          )}
          {failed !== null && (
            <Button onClick={onRetry} className="max-sm:h-11">
              Try again
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
