import { BookMarked, Copy } from "lucide-react";
import { app } from "../env";
import { ActivityShot, Frame, Ledger } from "../shots/Shots";
import { Lookup } from "./Lookup";

const TRY = ["facebook/react", "BurntSushi/ripgrep", "vercel/next.js"];

/** A command to copy, as a quiet pill in a line of text. */
export function InlineCommand({ command }: { command: string }) {
  return (
    <span className="inline-flex h-8 items-center gap-2 rounded-lg bg-sunken ps-2.5 pe-1 font-mono text-[13px] text-ink">
      <span aria-hidden className="text-data">
        $
      </span>
      <code>{command}</code>
      <button
        type="button"
        data-copy-text={command}
        aria-label={`Copy ${command}`}
        className="grid size-7 cursor-pointer place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
      >
        <Copy size={14} aria-hidden />
      </button>
    </span>
  );
}

/** A repository to try, opened on the app. */
export function RepoChip({ repo }: { repo: string }) {
  return (
    <a
      href={app(`/gh/${repo}`)}
      className="flex h-11 items-center gap-2 rounded-full border border-rule bg-surface ps-3 pe-4 t-body-m text-ink no-underline hover:border-rule-strong sm:h-9"
    >
      <BookMarked size={16} aria-hidden className="text-ink-2" />
      {repo}
    </a>
  );
}

/** The top of the page: what commitscape is for, the lookup with repositories to try, the command line as the second way in, and Activity as the Report shows it. Drawn visible, with no script needed. */
export function Hero() {
  return (
    <section className="flex flex-col items-center gap-10 overflow-hidden px-(--frame-inset) pt-10 sm:gap-16 sm:pt-22">
      <div className="flex w-full max-w-220 flex-col gap-6 sm:items-center sm:gap-8">
        <div className="flex flex-col gap-4 sm:items-center sm:gap-6">
          <span className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-[5px] bg-brand-100 px-[7px] t-th text-brand-700">
              Open source
            </span>
            <span className="t-small text-ink-3 max-sm:hidden">
              Works on any public GitHub repository, no sign-in needed
            </span>
            <span className="t-small text-ink-3 sm:hidden">No sign-in for public repositories</span>
          </span>
          <h1 className="m-0 text-[46px] leading-[48px] font-semibold tracking-[-0.035em] text-ink sm:text-center sm:text-[68px] sm:leading-[72px]">
            Know any repository
            <br />
            by its history.
          </h1>
          <p className="m-0 max-w-160 text-[17px] leading-[26px] text-ink-2 sm:text-center sm:text-[19px] sm:leading-[30px]">
            Paste a repository to get its Report: when the work happens, who built it
            <span className="max-sm:hidden">, who is still around,</span> and which code is fragile.
          </p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:items-center sm:gap-4">
          <div className="w-full max-w-150">
            <Lookup autoFocus />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="pe-1 t-small text-ink-3 max-sm:hidden">Try</span>
            {TRY.map((r, i) => (
              <span key={r} className={i === 1 ? "max-sm:hidden" : "contents"}>
                <RepoChip repo={r} />
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="t-small text-ink-3">
            <span className="max-sm:hidden">Or, in any repository on your machine</span>
            <span className="sm:hidden">Or in a terminal</span>
          </span>
          <InlineCommand command="npx commitscape" />
        </div>
      </div>
      <Frame
        label="Activity in a Report: the commits in the Window, a typical week and Commits by week"
        className="hero-shot w-full max-w-288 rounded-t-xl border-b-0 shadow-lg max-md:hidden"
      >
        <ActivityShot />
      </Frame>
      <Frame
        label="Activity in a Report: the commits in the Window and a typical week"
        className="w-full max-w-80 rounded-t-xl border-b-0 px-6 pt-6 pb-2 shadow-lg md:hidden"
      >
        <Ledger />
      </Frame>
    </section>
  );
}
