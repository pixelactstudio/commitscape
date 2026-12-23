import { Clock } from "@untitledui/icons";
import { Logo } from "../components/Logo";
import { cx, ringInside } from "../ds/cx";
import { Pressable } from "../ds/Pressable";

/** A link that opens nothing any more: that it ended, and what to do. */
export function LinkClosed({ title, words }: { title: string; words: string }) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface-sheet">
      <header className="flex h-13 items-center border-b border-line-default px-4">
        <Pressable
          href="/"
          className={cx(
            "flex items-center gap-2 rounded-sm type-heading-16 text-primary no-underline",
            ringInside,
          )}
        >
          <Logo size={20} />
          commitscape
        </Pressable>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center outline-none"
      >
        <Clock size={20} className="text-secondary" aria-hidden />
        <h1 tabIndex={-1} className="type-heading-16 text-primary">
          {title}
        </h1>
        <p className="max-w-90 type-body-14 text-balance text-secondary">{words}</p>
      </main>
    </div>
  );
}
