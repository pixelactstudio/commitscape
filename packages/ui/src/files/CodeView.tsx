import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type MouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CodeLine } from "../ds/CodeLine";
import { cx, ringInside } from "../ds/cx";
import { calmSheet, slotClass } from "../git/highlight";

const SHEET = calmSheet(".code-view");
const WIDEST = 400;
const PHONE = "(max-width: 639px)";

const watchPhone = (changed: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** Whether the page is a phone wide, where code is larger and its rows higher. */
const usePhone = () =>
  useSyncExternalStore(
    watchPhone,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );

/** What stands at the end of a line: who wrote the run that starts there. */
export type LineNote = { words: string; title: string; onOpen: () => void };

export type CodeViewProps = {
  lines: readonly string[];
  tokens: [string, number][][] | null;
  /** The colour token of each line's bar, or null for no bar. */
  tone: ((line: number) => string | null) | null;
  notes: ReadonlyMap<number, LineNote>;
  chosen: readonly [number, number] | null;
  onChoose: (line: number, more: boolean) => void;
  lineHref: (line: number) => string | undefined;
  /** The lines on screen, the first and the last. */
  onShown: (from: number, to: number) => void;
  /** Show this line; a new `ask` shows it again. */
  jump: { line: number; at: "start" | "center"; ask: number } | null;
  label: string;
  className?: string;
};

const modified = (e: MouseEvent) => e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey;

const Text = memo(function Text({
  tokens,
  plain,
}: {
  tokens: [string, number][] | undefined;
  plain: string;
}) {
  if (!tokens) return plain || " ";
  return tokens.map(([text, slot], i) =>
    slot ? (
      <span key={i} className={slotClass(slot)}>
        {text}
      </span>
    ) : (
      text
    ),
  );
});

/** A file's lines, only those on screen: the bar of when or who beside each, its number a link to it, who wrote a run at its end. */
export function CodeView({
  lines,
  tokens,
  tone,
  notes,
  chosen,
  onChoose,
  lineHref,
  onShown,
  jump,
  label,
  className,
}: CodeViewProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const height = phone ? 28 : 20;
  const longest = useMemo(
    () =>
      Math.min(
        WIDEST,
        lines.reduce((m, l) => Math.max(m, l.length), 0),
      ),
    [lines],
  );
  const virtual = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => height,
    overscan: 24,
    paddingStart: 16,
    paddingEnd: 16,
    initialRect: { width: 700, height: 900 },
  });
  useEffect(() => {
    virtual.measure();
  }, [height, virtual]);
  useEffect(() => {
    if (jump && jump.line >= 1 && jump.line <= lines.length)
      virtual.scrollToIndex(jump.line - 1, { align: jump.at });
  }, [jump, lines.length, virtual]);
  const items = virtual.getVirtualItems();
  const offset = virtual.scrollOffset ?? 0;
  const view = scroller.current?.clientHeight ?? 892;
  const first = Math.min(
    lines.length,
    Math.max(1, Math.floor(Math.max(0, offset - 16) / height) + 1),
  );
  const last = Math.min(lines.length, Math.max(first, Math.floor((offset + view - 16) / height)));
  useEffect(() => {
    onShown(first, last);
  }, [first, last, onShown]);
  return (
    <div
      ref={scroller}
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cx("code-view overflow-auto bg-surface-sheet", ringInside, className)}
      style={{ tabSize: 4 }}
    >
      <style>{SHEET}</style>
      <div
        className="relative min-w-full"
        style={{
          height: virtual.getTotalSize(),
          width: `calc(${longest}ch + 6rem)`,
          fontFamily: "var(--font-plex-mono)",
          fontSize: phone ? 14 : 12,
        }}
      >
        {items.map((v) => {
          const n = v.index + 1;
          const bar = tone?.(n) ?? null;
          const note = notes.get(n);
          const on = !!chosen && n >= chosen[0] && n <= chosen[1];
          return (
            <div
              key={v.key}
              data-line={n}
              data-chosen={on || undefined}
              className={cx("absolute inset-x-0 top-0 flex", on && "bg-surface-selected")}
              style={{ height, transform: `translateY(${v.start}px)` }}
            >
              <span
                aria-hidden
                className="w-1 shrink-0"
                style={bar ? { background: `var(--${bar})` } : undefined}
              />
              <CodeLine
                kind="file"
                className="flex-1"
                newNumber={
                  <a
                    href={lineHref(n)}
                    tabIndex={-1}
                    aria-label={`Line ${n}`}
                    onClick={(e) => {
                      if (modified(e)) return;
                      e.preventDefault();
                      onChoose(n, e.shiftKey);
                    }}
                    className="block cursor-pointer text-inherit no-underline hov:text-primary"
                  >
                    {n}
                  </a>
                }
                blame={
                  note && !phone ? (
                    <button
                      type="button"
                      tabIndex={-1}
                      title={note.title}
                      onClick={note.onOpen}
                      className={cx(
                        "cursor-pointer rounded-sm px-1 font-sans whitespace-nowrap hov:text-primary hov:underline",
                        on
                          ? "bg-surface-selected shadow-[-12px_0_0_var(--surface-selected),16px_0_0_var(--surface-selected)]"
                          : "bg-surface-sheet shadow-[-12px_0_0_var(--surface-sheet),16px_0_0_var(--surface-sheet)]",
                      )}
                    >
                      {note.words}
                    </button>
                  ) : undefined
                }
              >
                <Text tokens={tokens?.[v.index]} plain={lines[v.index] ?? ""} />
              </CodeLine>
            </div>
          );
        })}
      </div>
    </div>
  );
}
