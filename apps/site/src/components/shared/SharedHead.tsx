import type { ReactNode } from "react";
import { RuleH } from "@commitscape/ui/sheet";

/** The head of a Shared page: what it is, its name, one line on how it was made, and its actions. */
export function SharedHead({
  eyebrow,
  title,
  words,
  actions,
}: {
  eyebrow: string;
  title: ReactNode;
  words: string;
  actions?: ReactNode;
}) {
  return (
    <>
      <header className="flex flex-col gap-3 px-4 py-8 sm:flex-row sm:items-end sm:justify-between sm:px-sheet-pad">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="t-small-m text-brand-600">{eyebrow}</span>
          <h1 className="m-0 t-display break-words text-ink">{title}</h1>
          <p className="m-0 max-w-2xl t-body text-ink-2 text-pretty">{words}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <RuleH />
    </>
  );
}
