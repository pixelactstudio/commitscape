import type { ReactNode } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp } from "@untitledui/icons";
import { Button, IconButton, PageBar, PhoneTab, ViewTab } from "../ds";
import { NEW_TAB } from "./links";

export type PullsView = "open" | "merged" | "closed" | "all" | "time";

export type PullsTabs = {
  view: PullsView;
  counts: { open: number; merged: number; closed: number } | null;
  hrefs: { open: string; merged: string; closed: string; time: string };
};

const TABS = [
  { view: "open", label: "Open", short: "Open" },
  { view: "merged", label: "Merged", short: "Merged" },
  { view: "closed", label: "Closed", short: "Closed" },
  { view: "time", label: "How long it takes", short: "How long" },
] as const;

export function PullsBar({
  view,
  counts,
  hrefs,
  actions,
}: PullsTabs & { actions?: ReactNode }) {
  return (
    <PageBar
      title="Pull requests"
      tabs={TABS.map((t) => (
        <ViewTab
          key={t.view}
          label={t.label}
          current={view === t.view}
          count={t.view === "time" ? null : (counts?.[t.view] ?? null)}
          href={hrefs[t.view]}
          className="max-sm:hidden"
        />
      ))}
      actions={actions}
    />
  );
}

/** The same views on a phone, under the page's finding. */
export function PullsPhoneTabs({ view, counts, hrefs }: PullsTabs) {
  return (
    <nav
      aria-label="Views of pull requests"
      className="flex gap-4 overflow-x-auto border-b border-line-default px-4 sm:hidden"
    >
      {TABS.map((t) => (
        <PhoneTab
          key={t.view}
          label={t.short}
          current={view === t.view}
          count={t.view === "open" ? (counts?.open ?? null) : null}
          href={hrefs[t.view]}
        />
      ))}
    </nav>
  );
}

export function GitHubAction({ href }: { href: string }) {
  return (
    <Button href={href} trailing={ArrowUpRight} {...NEW_TAB} className="max-sm:hidden">
      Open on GitHub
    </Button>
  );
}

/** The head of one pull request's page: the way back to the list, and the ones beside it. */
export function PullBar({
  number,
  back,
  place,
  previous,
  next,
}: {
  number: number;
  back: string;
  place?: string | undefined;
  previous?: string | undefined;
  next?: string | undefined;
}) {
  return (
    <PageBar
      title={`#${number}`}
      crumb={{ page: "Pull requests", href: back }}
      actions={
        place ? (
          <span className="flex h-7 items-center gap-1 max-sm:hidden">
            <span className="pr-1 type-small-13 text-tertiary">{place}</span>
            <IconButton
              icon={ChevronUp}
              label="The one before"
              size="xs"
              href={previous}
              disabled={!previous}
            />
            <IconButton
              icon={ChevronDown}
              label="The next one"
              size="xs"
              href={next}
              disabled={!next}
            />
          </span>
        ) : undefined
      }
    />
  );
}
