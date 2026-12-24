import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  ClockRewind,
  GitPullRequest,
  Zap,
} from "@untitledui/icons";
import { Button, ChangeMark, CodeFold, CodeLine, cx, Pressable, ringInside, Step } from "../ds";
import { grouped, many, short } from "../format";
import { Byline, type PeekProps } from "./Peek";
import { fileName, whyNoLines, type ChangedFile, type JourneyStep, type Worth } from "./model";
import { firstLines, patchRows } from "./patch";
import { Marks } from "../git/Marks";
import { useMarkedPatch } from "../git/useMarkedPatch";

export type CommitViewProps = {
  title: string;
  author: PeekProps["author"];
  coauthors: string[];
  when: string;
  pull: { number: number; href: string | undefined } | null;
  github: string | null;
  body: string[] | null;
  journey: JourneyStep[] | null;
  files: ChangedFile[] | null;
  /** How many files the commit changed, which may be more than `files` holds. */
  filesTotal: number;
  /** GitHub's answer stops before the commit's last file. */
  cut: boolean;
  totals: { added: number; removed: number } | null;
  /** Why the lines cannot be read; null while they are on their way or here. */
  noLines: string | null;
  loadingLines: boolean;
  open: string | null;
  onOpen: (path: string | null) => void;
  fileHref: (path: string) => string | undefined;
  worth: Worth[];
};

const MOST_LINES = 160;

const WORTH_ICONS = { hotspots: Zap, test: CheckCircle, after: ClockRewind } as const;

const sectionTitle = "type-heading-16 text-primary max-sm:type-heading-20";

/** One commit: what it says, its way to a release, its files and their lines. */
export function CommitView({
  title,
  author,
  coauthors,
  when,
  pull,
  github,
  body,
  journey,
  files,
  filesTotal,
  cut,
  totals,
  noLines,
  loadingLines,
  open,
  onOpen,
  fileHref,
  worth,
}: CommitViewProps) {
  return (
    <div data-commit-page className="flex min-w-0 flex-col">
      <div className="flex flex-col gap-6 px-6 py-7 max-sm:gap-3 max-sm:px-4 max-sm:pt-2 max-sm:pb-4">
        <div className="flex items-start gap-12 max-lg:flex-col max-lg:gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2 max-lg:w-full">
            <h2 className="type-title-28 break-words text-primary">{title}</h2>
            <Byline author={author} coauthors={coauthors} rest={when} joiner=" " />
          </div>
          <div className="flex shrink-0 gap-2 pt-0.5 max-sm:hidden">
            {pull?.href && (
              <Button href={pull.href} icon={GitPullRequest}>
                Pull request #{pull.number}
              </Button>
            )}
            {github && (
              <Button href={github} trailing={ArrowUpRight}>
                Open on GitHub
              </Button>
            )}
          </div>
        </div>
        {body === null ? (
          <div aria-hidden className="flex max-w-180 flex-col gap-2.5 py-1">
            {["w-full", "w-11/12", "w-1/2"].map((w) => (
              <span key={w} className={cx("h-2.5 rounded-[3px] bg-data-track", w)} />
            ))}
          </div>
        ) : (
          body.length > 0 && (
            <div className="flex max-w-180 flex-col gap-3">
              {body.map((p, i) => (
                <p key={i} className="type-body-14 break-words whitespace-pre-line text-primary">
                  {p}
                </p>
              ))}
            </div>
          )
        )}
        <div className="grid auto-cols-fr grid-flow-col gap-2 sm:hidden">
          {pull?.href && (
            <Button size="lg" full href={pull.href} icon={GitPullRequest}>
              #{pull.number}
            </Button>
          )}
          {github && (
            <Button size="lg" full href={github} trailing={ArrowUpRight}>
              GitHub
            </Button>
          )}
        </div>
        {journey && journey.length > 1 && (
          <ol aria-label="Where it is" className="flex gap-4 pt-2 max-sm:hidden">
            {journey.map((s, i) => (
              <Step
                key={s.key}
                state={s.state}
                title={s.title}
                when={s.when}
                last={i === journey.length - 1}
              />
            ))}
          </ol>
        )}
      </div>
      {journey && journey.length > 1 && (
        <section className="flex flex-col gap-4 border-t border-line-default p-4 sm:hidden">
          <h3 className={sectionTitle}>Where it is now</h3>
          <ol className="flex flex-col">
            {journey.map((s, i) => (
              <Step
                key={s.key}
                down
                state={s.state}
                title={s.title}
                when={s.when}
                last={i === journey.length - 1}
              />
            ))}
          </ol>
        </section>
      )}
      <div className="flex min-w-0 flex-col border-t border-line-default lg:grid lg:grid-cols-[19.75rem_minmax(0,1fr)] lg:items-start">
        <div className="max-lg:contents lg:sticky lg:top-13 lg:max-h-[calc(100dvh-4.5rem)] lg:self-start lg:overflow-y-auto lg:border-r lg:border-line-default">
          <FileList
            files={files}
            total={filesTotal}
            totals={totals}
            github={github}
            open={open}
            onOpen={onOpen}
          />
          {worth.length > 0 && (
            <section
              aria-label="Worth knowing"
              className="order-1 flex flex-col gap-4 border-line-default px-6 pt-5 pb-6 max-lg:border-b max-sm:p-4 lg:border-t"
            >
              <h3 className={sectionTitle}>Worth knowing</h3>
              <ul className="flex flex-col gap-4">
                {worth.map((w) => {
                  const Mark = WORTH_ICONS[w.key];
                  return (
                    <li key={w.key} className="flex gap-3">
                      <span className="grid size-5 shrink-0 place-items-center">
                        <Mark
                          size={16}
                          className={w.watch ? "text-watch" : "text-secondary"}
                          aria-hidden
                        />
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="type-body-14-medium text-primary">{w.title}</span>
                        <span className="type-small-13 break-words text-secondary">{w.detail}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
        <div className="order-3 flex min-w-0 flex-col max-lg:border-t max-lg:border-line-default">
          {noLines !== null && (
            <p role="status" className="px-6 py-4 type-body-14 text-secondary max-sm:px-4">
              {noLines}
            </p>
          )}
          {files === null
            ? Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex h-12 items-center border-b border-line-default px-6">
                  <span aria-hidden className="h-2.5 w-60 rounded-[3px] bg-data-track" />
                </div>
              ))
            : files.map((f) => (
                <FileSection
                  key={f.path}
                  file={f}
                  open={noLines === null && f.path === open}
                  loading={loadingLines}
                  noLines={noLines !== null}
                  cut={cut}
                  github={github}
                  href={fileHref(f.path)}
                  onToggle={() => onOpen(f.path === open ? null : f.path)}
                />
              ))}
        </div>
      </div>
    </div>
  );
}

function FileList({
  files,
  total,
  totals,
  github,
  open,
  onOpen,
}: {
  files: ChangedFile[] | null;
  total: number;
  totals: CommitViewProps["totals"];
  github: string | null;
  open: string | null;
  onOpen: (path: string) => void;
}) {
  return (
    <section
      aria-label="Files changed"
      className="order-2 flex flex-col gap-0.5 px-3 py-5 max-lg:px-0"
    >
      <h3 className={cx(sectionTitle, "px-3 pb-2 max-sm:px-4")}>
        {files === null && total === 0
          ? "Files"
          : `${many(total, "file", "files")}${totals ? `, +${short(totals.added)} −${short(totals.removed)}` : ""}`}
      </h3>
      <ul className="flex flex-col gap-0.5 max-lg:gap-0">
        {files?.map((f) => {
          const current = f.path === open;
          const folder = f.path.slice(0, Math.max(0, f.path.lastIndexOf("/")));
          return (
            <li key={f.path} className="max-lg:border-b max-lg:border-line-subtle">
              <Pressable
                onClick={() => onOpen(f.path)}
                aria-current={current || undefined}
                title={f.path}
                className={cx(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-left max-lg:rounded-none max-sm:h-15 max-sm:px-4",
                  current ? "bg-surface-selected max-lg:bg-transparent" : "hov:bg-surface-hover",
                  ringInside,
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1 max-lg:gap-0">
                  <span className="flex items-center gap-2">
                    <span
                      className={cx(
                        "min-w-0 flex-1 truncate text-primary",
                        current ? "type-body-14-medium" : "type-body-14 max-sm:type-body-14-medium",
                      )}
                    >
                      {fileName(f.path)}
                    </span>
                    {f.added !== null && (
                      <span className="shrink-0 type-small-13 text-primary max-lg:hidden">
                        +{short(f.added)}
                      </span>
                    )}
                    {f.removed !== null && (
                      <span className="shrink-0 type-small-13 text-tertiary max-lg:hidden">
                        −{short(f.removed)}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 truncate type-small-13 text-tertiary">
                      {folder || "Top folder"}
                    </span>
                    <span className="flex-1 max-lg:hidden" />
                    {f.hotspot && (
                      <span className="shrink-0 type-small-13 text-watch">Hotspot</span>
                    )}
                  </span>
                </span>
                {f.added !== null && (
                  <span className="shrink-0 type-body-14 text-primary lg:hidden">
                    +{short(f.added)}
                  </span>
                )}
                {f.removed !== null && (
                  <span className="w-9 shrink-0 text-right type-body-14 text-tertiary lg:hidden">
                    −{short(f.removed)}
                  </span>
                )}
              </Pressable>
            </li>
          );
        })}
      </ul>
      {files && total > files.length && (
        <p className="px-3 pt-2 type-small-13 text-secondary max-sm:px-4">
          {grouped(files.length)} of the {grouped(total)} files are listed.{" "}
          {github && <GitHubLink href={github}>See them on GitHub</GitHubLink>}
        </p>
      )}
    </section>
  );
}

function GitHubLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      className={cx("rounded-sm text-primary underline underline-offset-2", ringInside)}
    >
      {children}
    </a>
  );
}

function FileSection({
  file,
  open,
  loading,
  noLines,
  cut,
  github,
  href,
  onToggle,
}: {
  file: ChangedFile;
  open: boolean;
  loading: boolean;
  noLines: boolean;
  cut: boolean;
  github: string | null;
  href: string | undefined;
  onToggle: () => void;
}) {
  const [whole, setWhole] = useState(false);
  const base = file.path.lastIndexOf("/") + 1;
  const rows = useMemo(() => (open && file.patch ? patchRows(file.patch) : []), [open, file.patch]);
  const marks = useMarkedPatch(rows, file.path);
  const shown = firstLines(rows, whole ? rows.length : MOST_LINES);
  const first = rows.find((r) => r.type === "line");
  const from = first?.type === "line" ? (first.new ?? first.old) : null;
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <section
      id={`file-${file.path}`}
      aria-label={file.path}
      className={cx(
        "min-w-0 scroll-mt-13 border-b border-line-default last:border-b-0",
        !open && "max-sm:hidden",
      )}
    >
      <div className="flex h-12 items-center gap-2.5 pr-6 pl-4 max-sm:h-13 max-sm:px-4">
        <Pressable
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? `Fold ${file.path}` : `Show ${file.path}`}
          className={cx(
            "grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm max-sm:hidden",
            ringInside,
          )}
        >
          <Arrow size={16} className="text-tertiary" aria-hidden />
        </Pressable>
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
            {file.path.slice(0, base)}
          </span>
          <span className="min-w-0 truncate type-body-14-medium text-primary">
            {file.path.slice(base)}
          </span>
        </Pressable>
        {from !== null && (
          <span className="shrink-0 type-small-13 text-tertiary sm:hidden">from line {from}</span>
        )}
        {file.hotspot && (
          <span className="shrink-0 type-small-13 text-watch max-sm:hidden">Hotspot</span>
        )}
        {file.added !== null && file.removed !== null && (
          <span className="flex shrink-0 items-center gap-2.5 max-sm:hidden">
            <ChangeMark added={file.added} removed={file.removed} />
            <span className="w-9 text-right type-small-13 text-primary">+{short(file.added)}</span>
            <span className="w-9 text-right type-small-13 text-tertiary">
              −{short(file.removed)}
            </span>
          </span>
        )}
      </div>
      {open && !noLines && (
        <div className="overflow-x-auto border-t border-line-default py-3 max-sm:py-2">
          {loading ? (
            <div aria-hidden className="flex flex-col gap-2 px-6">
              {["w-2/3", "w-1/2", "w-3/4", "w-1/3", "w-3/5", "w-2/5"].map((w) => (
                <span key={w} className={cx("h-3 rounded-[3px] bg-data-track", w)} />
              ))}
            </div>
          ) : !file.patch ? (
            <p className="px-6 type-small-13 text-secondary max-sm:px-4">
              {whyNoLines(file, cut)}{" "}
              {github && <GitHubLink href={github}>Read it on GitHub</GitHubLink>}
            </p>
          ) : (
            <div className="min-w-max">
              {shown.rows.map((r, i) =>
                r.type === "gap" ? (
                  <CodeFold key={r.key} lines={r.lines} />
                ) : (
                  <CodeLine
                    key={i}
                    kind={r.kind}
                    oldNumber={r.old}
                    newNumber={r.new}
                    className="max-sm:[&>span:nth-child(-n+2)]:hidden"
                  >
                    <Marks pieces={marks(i)} plain={r.text} />
                  </CodeLine>
                ),
              )}
              {shown.rest > 0 && (
                <CodeFold
                  onOpen={() => setWhole(true)}
                  label={`The rest of this file, ${many(shown.added, "more added", "more added")} and ${many(shown.removed, "removed", "removed")}`}
                />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
