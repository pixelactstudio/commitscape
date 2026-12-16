import { memo, useContext, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { BlameRange } from "@commitscape/data";
import { Avatar } from "../sheet/atoms";
import { date, grouped } from "../format";
import { TIP_GAP, Tooltip } from "../charts/Tip";
import { TipContext } from "../charts/tip";
import { highlight, type Marked } from "../git/highlight";
import { ageOf } from "./data";

export const LINE_HEIGHT = 20;
const WIDEST = 400;
const GUTTER_W = 188;
const AGE_W = 3;
const BLAME_W = GUTTER_W + AGE_W;

const SHEET = [
  [".syn-keyword", "font-weight:600;color:var(--color-text-primary)"],
  [".syn-type", "color:var(--color-text-secondary)"],
  [".syn-tag", "color:var(--color-text-secondary)"],
  [".syn-function", "font-weight:500;color:var(--color-text-primary)"],
  [".syn-heading", "font-weight:600;color:var(--color-text-primary)"],
  [".syn-string", "color:var(--color-text-secondary)"],
  [".syn-number", "color:var(--color-text-secondary)"],
  [".syn-constant", "color:var(--color-text-secondary)"],
  [".syn-attribute", "color:var(--color-text-secondary)"],
  [".syn-link", "color:var(--color-text-secondary);text-decoration:underline"],
  [".syn-comment", "color:var(--color-text-tertiary)"],
  [".syn-punctuation", "color:var(--color-text-tertiary)"],
  [".syn-operator", "color:var(--color-text-tertiary)"],
  [".syn-added-marker", "color:var(--add)"],
  [".syn-removed-marker", "color:var(--remove)"],
]
  .map(([k, v]) => `.code-source ${k}{${v}}`)
  .join("");

const SLOT_CLASS = [
  "",
  "syn-keyword",
  "syn-string",
  "syn-comment",
  "syn-number",
  "syn-function",
  "syn-type",
  "",
  "syn-operator",
  "syn-constant",
  "syn-tag",
  "syn-attribute",
  "",
  "syn-punctuation",
  "syn-added-marker",
  "syn-removed-marker",
  "syn-heading",
  "syn-link",
];

const modified = (e: MouseEvent) =>
  e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

export type Blame = { ranges: readonly BlameRange[]; now: number; since: number; solo: boolean };

type LineProps = {
  n: number;
  stick: number;
  chosen: boolean;
  tokens: [string, number][] | undefined;
  plain: string;
  wrap: boolean;
  href: string | undefined;
  onPick: (n: number) => void;
};

const Line = memo(function Line({
  n,
  stick,
  chosen,
  tokens,
  plain,
  wrap,
  href,
  onPick,
}: LineProps) {
  return (
    <>
      <a
        href={href}
        tabIndex={-1}
        onClick={(e) => {
          if (modified(e)) return;
          e.preventDefault();
          onPick(n);
        }}
        className={`sticky z-(--z-raised) flex w-14 flex-none cursor-pointer justify-end self-stretch pe-3.5 font-mono text-[11.5px] leading-5 no-underline tabular-nums select-none hover:text-ink ${chosen ? "bg-brand-50 text-brand-600" : "bg-canvas text-ink-4"}`}
        style={{ insetInlineStart: stick }}
      >
        {n}
      </a>
      <span className={`min-w-0 pe-8 ${wrap ? "break-all whitespace-pre-wrap" : "whitespace-pre"}`}>
        {tokens
          ? tokens.map(([text, slot], i) =>
              SLOT_CLASS[slot] ? (
                <span key={i} className={SLOT_CLASS[slot]}>
                  {text}
                </span>
              ) : (
                text
              ),
            )
          : plain || " "}
      </span>
    </>
  );
});

function BlameCell({
  n,
  range,
  first,
  blame,
  total,
  chosen,
  onChoose,
}: {
  n: number;
  range: BlameRange | undefined;
  first: boolean;
  blame: Blame;
  total: number;
  chosen: boolean;
  onChoose: (sha: string | null) => void;
}) {
  const { show, hide } = useContext(TipContext);
  if (!range) return <span className="flex-none" style={{ width: BLAME_W }} />;
  const recent = range.at >= blame.since;
  const age = recent ? "var(--data)" : "var(--data-past)";
  const tip = (el: Element) => {
    const r = el.getBoundingClientRect();
    show(
      {
        clientX: r.left + 10 - TIP_GAP,
        clientY: r.top + (range.to - n + 1) * LINE_HEIGHT + 4 - TIP_GAP,
      },
      <Tooltip
        title={range.subject}
        rows={[
          {
            label: "Written",
            value: `${date(range.at)}, by ${range.person.name}`,
            colour: age,
          },
          { label: "Commit", value: range.sha.slice(0, 7), shape: "none" },
          {
            label: "Lines here",
            value: `${grouped(range.to - range.from + 1)} of ${grouped(total)}`,
            shape: "none",
          },
        ]}
        hint={chosen ? "Click to clear the mark" : "Click to mark its lines"}
      />,
    );
  };
  return (
    <>
      <button
        type="button"
        tabIndex={first ? 0 : -1}
        onClick={() => onChoose(chosen ? null : range.sha)}
        onMouseEnter={(e) => tip(e.currentTarget)}
        onMouseLeave={hide}
        onFocus={(e) => tip(e.currentTarget)}
        onBlur={hide}
        aria-label={`${range.subject}, ${range.person.name}, ${date(range.at)}, ${range.sha.slice(0, 7)}`}
        className={`plain-button flex h-5 flex-none items-center gap-1.5 ps-3 pe-2.5 text-start ${range.from === n && n > 1 ? "border-t border-rule" : ""} ${chosen ? "bg-brand-50" : "hover:bg-hover"}`}
        style={{ width: GUTTER_W }}
      >
        {first && (
          <>
            {!blame.solo && (
              <Avatar login={range.person.login} name={range.person.name} size={16} />
            )}
            <span className="min-w-0 flex-1 truncate t-small text-ink-2">
              {blame.solo ? range.subject : range.person.name}
            </span>
            <span className="flex-none t-micro text-ink-3 tabular-nums">
              {ageOf(range.at, blame.now)}
            </span>
          </>
        )}
      </button>
      <span aria-hidden className="h-5 flex-none" style={{ width: AGE_W, background: age }} />
    </>
  );
}

function linesOf(text: string): string[] {
  const all = text.split(/\r?\n/);
  if (all.length > 1 && all[all.length - 1] === "") all.pop();
  return all;
}

/** A file's text in the sheet's ink, a line at a time and only the lines on screen: plain at once, then weighted by its syntax; a line number is a link to that line. With Blame on, a gutter beside it says who last changed each run of lines and how long ago, with an age bar in purple when inside the Window; hovering a run explains it below the run, and choosing one marks its lines. */
export function Source({
  text,
  lang,
  line,
  onLine,
  wrap = false,
  lineHref,
  label,
  blame,
  onShown,
}: {
  text: string;
  lang: string;
  line: number | undefined;
  onLine: (n: number | undefined) => void;
  wrap?: boolean;
  lineHref?: (n: number) => string;
  label: string;
  blame: Blame | null;
  onShown?: (from: number, to: number, of: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => linesOf(text), [text]);
  const [marked, setMarked] = useState<{ text: string; value: Marked } | null>(null);
  const [sha, setSha] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void highlight(text, lang).then((value) => {
      if (current && value) setMarked({ text, value });
    });
    return () => {
      current = false;
    };
  }, [text, lang]);
  const ready = marked && marked.text === text ? marked.value : null;
  const longest = useMemo(
    () =>
      Math.min(
        WIDEST,
        lines.reduce((m, l) => Math.max(m, l.length), 0),
      ),
    [lines],
  );
  const owner = useMemo(() => {
    if (!blame) return null;
    const at: (BlameRange | undefined)[] = new Array(lines.length);
    for (const r of blame.ranges)
      for (let i = Math.max(1, r.from); i <= Math.min(lines.length, r.to); i++) at[i - 1] = r;
    return at;
  }, [blame, lines.length]);
  const virtual = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => LINE_HEIGHT,
    overscan: 24,
  });
  useEffect(() => {
    virtual.measure();
  }, [wrap, virtual]);
  const picked = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [text]);
  useEffect(() => {
    if (line === picked.current) return;
    if (line && line >= 1 && line <= lines.length)
      virtual.scrollToIndex(line - 1, { align: "center" });
  }, [line, lines.length, virtual]);
  const items = virtual.getVirtualItems();
  const box = scroller.current;
  const top = box ? Math.max(1, Math.floor(box.scrollTop / LINE_HEIGHT) + 1) : 1;
  const shownTo = box
    ? Math.min(lines.length, Math.floor((box.scrollTop + box.clientHeight - 8) / LINE_HEIGHT))
    : Math.min(lines.length, items.at(-1)?.index ?? 0);
  useEffect(() => {
    onShown?.(top, Math.max(top, shownTo), lines.length);
  }, [top, shownTo, lines.length, onShown]);
  const pick = (n: number) => {
    picked.current = n === line ? undefined : n;
    onLine(picked.current);
  };
  return (
    <div
      ref={scroller}
      className="code-source min-h-0 flex-1 overflow-auto overscroll-contain bg-canvas font-mono text-[12px] leading-5 text-ink"
      style={{ tabSize: 4 }}
      aria-label={label}
      role="region"
      tabIndex={0}
    >
      <style>{SHEET}</style>
      <div
        className="relative pt-2 pb-6"
        style={{
          height: virtual.getTotalSize() + 32,
          width: wrap ? "100%" : `calc(${blame ? BLAME_W : 0}px + 3.5rem + ${longest}ch + 3rem)`,
          minWidth: "100%",
        }}
      >
        {items.map((v) => {
          const n = v.index + 1;
          const range = owner?.[v.index];
          const inRange = sha !== null && range?.sha === sha;
          const chosen = n === line || inRange;
          const first = !!range && (range.from === n || v.index === items[0]?.index);
          return (
            <div
              key={v.key}
              data-index={v.index}
              ref={wrap ? virtual.measureElement : undefined}
              className={`absolute inset-x-0 top-2 flex ${chosen ? "bg-brand-50" : ""}`}
              style={{
                minHeight: LINE_HEIGHT,
                height: wrap ? undefined : LINE_HEIGHT,
                transform: `translateY(${v.start}px)`,
              }}
            >
              {blame && (
                <span className="sticky start-0 z-(--z-raised) flex flex-none bg-canvas font-sans">
                  <BlameCell
                    n={n}
                    total={lines.length}
                    range={range}
                    first={first}
                    blame={blame}
                    chosen={inRange}
                    onChoose={setSha}
                  />
                </span>
              )}
              <Line
                n={n}
                stick={blame ? BLAME_W : 0}
                chosen={chosen}
                tokens={ready?.lines[v.index]}
                plain={lines[v.index] ?? ""}
                wrap={wrap}
                href={lineHref?.(n)}
                onPick={pick}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
