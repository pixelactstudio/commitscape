import type { ReactNode } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, Copy01, XClose } from "@untitledui/icons";
import { Button, ChangeMark, cx, Fact, IconButton, Person, useNotify } from "../ds";
import { copyText } from "../clipboard";
import { many, short } from "../format";
import { fileName, type ChangedFile } from "./model";

export type CommitFact = { name: string; value: ReactNode; detail?: ReactNode };

export type PeekProps = {
  sha: string;
  href: string;
  github: string | null;
  title: string;
  author: { name: string; login: string | null; you: boolean; href?: string };
  coauthors: string[];
  when: string;
  message: string[] | null;
  files: ChangedFile[] | null;
  /** How many files the commit changed, which may be more than `files` holds. */
  total: number;
  lines: number | null;
  facts: CommitFact[];
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
};

const FILES_SHOWN = 8;

/** Copies a commit's full hash. */
export function CopySha({ sha }: { sha: string }) {
  const notify = useNotify();
  return (
    <IconButton
      size="xs"
      icon={Copy01}
      label="Copy the commit id"
      onClick={() =>
        void copyText(sha).then(
          () => notify({ kind: "done", text: "Copied the commit id" }),
          () => notify({ kind: "failed", text: "Copying is not allowed here." }),
        )
      }
    />
  );
}

export function Byline({
  author,
  coauthors,
  rest,
  joiner = ", ",
}: {
  author: PeekProps["author"];
  coauthors: string[];
  rest: string;
  joiner?: string;
}) {
  const others = coauthors.length ? `with ${coauthors.join(", ")}` : "";
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 type-body-14 text-secondary">
      <Person
        name={author.name}
        login={author.login}
        who={author.you ? "you" : "somebody"}
        href={author.href}
        size={20}
      />
      <span>{[others, rest].filter(Boolean).join(joiner)}</span>
    </p>
  );
}

/** The picked commit beside the list: what it says, what it changes and where it went. */
export function Peek({
  sha,
  href,
  github,
  title,
  author,
  coauthors,
  when,
  message,
  files,
  total,
  lines,
  facts,
  onPrevious,
  onNext,
  onClose,
}: PeekProps) {
  return (
    <aside aria-label={`Commit ${sha.slice(0, 7)}`} data-commit-peek className="flex flex-col">
      <div className="flex h-13 items-center gap-1 pr-3 pl-6">
        <span className="type-code-12 text-secondary">{sha.slice(0, 7)}</span>
        <CopySha sha={sha} />
        <span className="flex-1" />
        <IconButton
          size="xs"
          icon={ChevronUp}
          label="Newer commit (K)"
          onClick={onPrevious}
          disabled={!onPrevious}
        />
        <IconButton
          size="xs"
          icon={ChevronDown}
          label="Older commit (J)"
          onClick={onNext}
          disabled={!onNext}
        />
        <IconButton size="xs" icon={XClose} label="Close" onClick={onClose} />
      </div>
      <div className="flex flex-col gap-3 px-6 pb-6">
        <h3 className="type-heading-20 break-words text-primary">{title}</h3>
        <Byline author={author} coauthors={coauthors} rest={when} />
        {message === null ? (
          <div aria-hidden className="flex flex-col gap-2 py-1">
            {["w-full", "w-11/12", "w-2/3"].map((w) => (
              <span key={w} className={cx("h-2.5 rounded-[3px] bg-data-track", w)} />
            ))}
          </div>
        ) : message.length > 0 ? (
          <p className="line-clamp-5 type-body-14 whitespace-pre-line text-primary">{message[0]}</p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="primary" href={href}>
            Read the change
          </Button>
          {github && (
            <Button href={github} trailing={ArrowUpRight}>
              Open on GitHub
            </Button>
          )}
        </div>
      </div>
      {files && total > 0 && (
        <section
          aria-label="Files"
          className="flex flex-col gap-1.5 border-t border-line-default px-6 py-6"
        >
          <h4 className="pb-2 type-heading-16 text-primary">
            {many(total, "file", "files")}
            {lines !== null && `, ${many(lines, "line", "lines")}`}
          </h4>
          <ul className="@container flex flex-col">
            {files.slice(0, FILES_SHOWN).map((f) => (
              <li key={f.path} className="flex h-8.5 items-center gap-2" title={f.path}>
                <span className="min-w-0 max-w-[60%] truncate type-body-14 text-primary">
                  {fileName(f.path)}
                </span>
                <span className="min-w-0 flex-1 truncate type-small-13 text-tertiary">
                  {f.path.slice(0, Math.max(0, f.path.lastIndexOf("/")))}
                </span>
                {f.hotspot && <span className="shrink-0 type-small-13 text-watch">Hotspot</span>}
                {f.added !== null && f.removed !== null && (
                  <>
                    <span className="shrink-0 @max-sm:hidden">
                      <ChangeMark added={f.added} removed={f.removed} />
                    </span>
                    <span className="w-9 shrink-0 text-right type-small-13 text-primary">
                      +{short(f.added)}
                    </span>
                    <span className="w-9 shrink-0 text-right type-small-13 text-tertiary">
                      −{short(f.removed)}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
          {total > Math.min(files.length, FILES_SHOWN) && (
            <a href={href} className="type-small-13 text-primary hover:underline">
              {many(total - Math.min(files.length, FILES_SHOWN), "more file", "more files")}
            </a>
          )}
        </section>
      )}
      {facts.length > 0 && (
        <dl className="flex flex-col gap-4 border-t border-line-default px-6 py-6">
          {facts.map((f) => (
            <Fact key={f.name} name={f.name} value={f.value} detail={f.detail} />
          ))}
        </dl>
      )}
    </aside>
  );
}
