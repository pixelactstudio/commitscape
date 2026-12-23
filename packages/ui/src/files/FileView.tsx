import type { ReactNode } from "react";
import { ArrowUpRight, ChevronLeft, Copy01, Zap } from "@untitledui/icons";
import { Button } from "../ds/Button";
import { cx, ringInside } from "../ds/cx";
import { PhoneTab } from "../ds/PhoneTab";
import { Pressable } from "../ds/Pressable";

export type FileTab = "code" | "owners" | "history";

export type FolderCrumb = { name: string; path: string; href?: string; onOpen?: () => void };

export type FileViewProps = {
  name: string;
  folders: FolderCrumb[];
  hotspot: boolean;
  sentence: string;
  githubHref: string | null;
  onCopyPath: () => void;
  copied: boolean;
  tab: FileTab;
  onTab: (tab: FileTab) => void;
  commits: number | null;
  /** The file's text, or what stands in its place. */
  body: ReactNode;
  history: ReactNode;
  story: ReactNode;
};

function Folders({ folders }: { folders: FolderCrumb[] }) {
  return (
    <nav aria-label="The folders it is in" className="flex min-w-0 flex-wrap type-body-14">
      {folders.map((f) => (
        <Pressable
          key={f.path}
          href={f.href}
          onClick={
            f.onOpen &&
            ((e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              f.onOpen?.();
            })
          }
          className={cx(
            "min-w-0 cursor-pointer truncate rounded-sm text-secondary no-underline hov:text-primary hov:underline",
            ringInside,
          )}
        >
          {f.name}/
        </Pressable>
      ))}
    </nav>
  );
}

function Hot() {
  return (
    <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-status-watch-soft px-2.25">
      <Zap size={14} className="text-status-watch" aria-hidden />
      <span className="type-small-13 text-watch">Hotspot</span>
    </span>
  );
}

/** One file: its name and what it is, its text with the column beside it, or its history. */
export function FileView(p: FileViewProps) {
  const last = p.folders.at(-1);
  const tabs: { tab: FileTab; label: string; count?: number | null }[] = [
    { tab: "code", label: "Code" },
    { tab: "owners", label: "Owners" },
    { tab: "history", label: "History", count: p.commits },
  ];
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-col px-4 pt-4 sm:hidden">
        <Pressable
          href={last?.href}
          onClick={
            last?.onOpen &&
            ((e) => {
              e.preventDefault();
              last.onOpen?.();
            })
          }
          className={cx(
            "flex min-h-11 items-center gap-1.5 rounded-md text-left type-body-16 text-secondary no-underline",
            ringInside,
          )}
        >
          <ChevronLeft size={20} className="shrink-0 text-tertiary" aria-hidden />
          <span className="truncate">{p.folders.map((f) => f.name).join("/") || "Files"}</span>
        </Pressable>
      </div>
      <div className="flex flex-wrap items-start gap-x-8 gap-y-3 px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-1 max-sm:pb-2">
        <div className="flex min-w-0 flex-1 basis-80 flex-col gap-1.5">
          <div className="max-sm:hidden">
            <Folders folders={p.folders} />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-3.5">
            <h2 className="min-w-0 type-title-28 break-all text-primary">{p.name}</h2>
            {p.hotspot && <Hot />}
          </div>
          <p className="type-body-14 text-secondary">{p.sentence}</p>
        </div>
        <div className="flex shrink-0 gap-2 max-sm:hidden">
          <Button icon={Copy01} onClick={p.onCopyPath}>
            {p.copied ? "Path copied" : "Copy the path"}
          </Button>
          {p.githubHref && (
            <Button href={p.githubHref} trailing={ArrowUpRight} target="_blank" rel="noreferrer">
              Open on GitHub
            </Button>
          )}
          <span role="status" className="sr-only">
            {p.copied ? "Path copied" : ""}
          </span>
        </div>
      </div>
      <nav
        aria-label="Views"
        className="flex gap-6 overflow-x-auto border-b border-line-default px-4 sm:hidden"
      >
        {tabs.map((t) => (
          <PhoneTab
            key={t.tab}
            label={t.label}
            count={t.count}
            current={p.tab === t.tab}
            onClick={() => p.onTab(t.tab)}
          />
        ))}
      </nav>
      <div className="flex min-w-0 flex-col border-t border-line-default max-sm:border-t-0 xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          {p.tab === "history" ? (
            p.history
          ) : (
            <div className={cx(p.tab === "owners" && "max-sm:hidden")}>{p.body}</div>
          )}
        </div>
        <aside
          aria-label="About this file"
          className={cx(
            "min-w-0 border-line-default max-xl:border-t xl:w-85 xl:shrink-0 xl:border-l",
            p.tab === "history" && "max-sm:hidden",
          )}
        >
          {p.story}
        </aside>
      </div>
    </div>
  );
}
