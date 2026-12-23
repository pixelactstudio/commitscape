import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, Copy01, File06, Link01, SearchMd, XClose } from "@untitledui/icons";
import { Menu, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import { Core, type Part } from "../drawings";
import { num } from "../drawings/format";
import { Button } from "../ds/Button";
import { Choice } from "../ds/Choice";
import { cx } from "../ds/cx";
import { IconButton } from "../ds/IconButton";
import { MenuItem } from "../ds/MenuItem";
import { SearchField } from "../ds/SearchField";
import { CodeView, type CodeViewProps, type LineNote } from "./CodeView";
import { partAt, type Mode, type Painted } from "./fileModel";

/** What blame has said: its colours, or why there are none. */
export type Colours =
  | { state: "ready"; painted: Painted }
  | { state: "loading" }
  | { state: "none"; words: string; retry?: () => void };

export type CodePanelProps = {
  lines: readonly string[];
  tokens: CodeViewProps["tokens"];
  parts: Part[];
  mode: Mode;
  onMode: (mode: Mode) => void;
  colours: Colours;
  /** The share of the lines written this year, when the colours are by year. */
  fresh: number | null;
  now: number;
  notes: ReadonlyMap<number, LineNote>;
  chosen: [number, number] | null;
  onChoose: CodeViewProps["onChoose"];
  onClear: () => void;
  lineHref: CodeViewProps["lineHref"];
  onCopy: (what: "lines" | "link") => void;
  copied: string | null;
  rawHref: string | null;
  label: string;
};

const MODES = [
  { value: "year" as const, label: "Year written" },
  { value: "who" as const, label: "Who wrote it" },
  { value: "plain" as const, label: "Plain" },
];

/** How high an element stands, so the map beside the code is as high as it. */
function useHeight(fallback: number): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      if (el.clientHeight > 0) setHeight(el.clientHeight);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, height];
}

/** A file read: what part is on screen, the map of the whole file, its lines and what the colours say. */
export function CodePanel(p: CodePanelProps) {
  const [shown, setShown] = useState<[number, number]>([1, 1]);
  const [jump, setJump] = useState<CodeViewProps["jump"]>(null);
  const [find, setFind] = useState<string | null>(null);
  const [hit, setHit] = useState<number | null>(null);
  const [box, height] = useHeight(892);
  const onShown = useCallback(
    (from: number, to: number) =>
      setShown((now) => (now[0] === from && now[1] === to ? now : [from, to])),
    [],
  );
  const go = useCallback(
    (line: number, at: "start" | "center") =>
      setJump((now) => ({ line, at, ask: (now?.ask ?? 0) + 1 })),
    [],
  );
  const picked = useRef<string>("");
  const chosenKey = p.chosen?.join("-") ?? "";
  useEffect(() => {
    if (!p.chosen || picked.current === chosenKey) return;
    picked.current = chosenKey;
    go(p.chosen[0], "center");
  }, [chosenKey, go]);
  const choose = (line: number, more: boolean) => {
    const next = more && p.chosen ? [p.chosen[0], line].sort((a, b) => a - b) : [line, line];
    picked.current = next.join("-");
    setHit(null);
    p.onChoose(line, more);
  };
  const matches = useMemo(() => {
    const wanted = find?.trim().toLowerCase();
    if (!wanted) return [];
    return p.lines.flatMap((l, i) => (l.toLowerCase().includes(wanted) ? [i + 1] : []));
  }, [find, p.lines]);
  const step = (by: number) => {
    if (!matches.length) return;
    const at = hit === null ? -1 : matches.indexOf(hit);
    const next = matches[(at + by + matches.length) % matches.length] ?? matches[0]!;
    setHit(next);
    go(next, "center");
  };
  const painted = p.colours.state === "ready" && p.mode !== "plain" ? p.colours.painted : null;
  const tone = useMemo(
    () => (painted ? (line: number) => painted.tones[line - 1] ?? null : null),
    [painted],
  );
  const part = partAt(p.parts, shown[0]);
  const total = p.lines.length;
  const runs = painted?.runs ?? [{ lines: Math.max(1, total), token: "data-track" }];
  const chosenWords = p.chosen
    ? p.chosen[0] === p.chosen[1]
      ? `Line ${num(p.chosen[0])} chosen`
      : `Lines ${num(p.chosen[0])} to ${num(p.chosen[1])} chosen`
    : null;
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-default py-1 pr-4 pl-6 max-sm:border-b-0 max-sm:pr-4 max-sm:pl-4">
        <div className="flex min-w-0 flex-1 items-baseline gap-3 max-sm:flex-col max-sm:gap-0">
          {part && (
            <span className="truncate type-body-14-medium text-primary max-sm:type-body-16-medium">
              {part.name}
            </span>
          )}
          <span className="truncate type-small-13 text-tertiary max-sm:type-body-14">
            {chosenWords ?? `Lines ${num(shown[0])} to ${num(shown[1])} of ${num(total)}`}
          </span>
        </div>
        {p.chosen && (
          <span className="flex items-center gap-1">
            <Button size="xs" variant="tertiary" icon={Copy01} onClick={() => p.onCopy("lines")}>
              Copy lines
            </Button>
            <Button size="xs" variant="tertiary" icon={Link01} onClick={() => p.onCopy("link")}>
              Copy link
            </Button>
            <IconButton size="xs" icon={XClose} label="Choose no line" onClick={p.onClear} />
          </span>
        )}
        {p.parts.length > 0 && (
          <Menu modal>
            <MenuTrigger
              render={
                <Button className="sm:hidden" size="lg" trailing={ChevronDown}>
                  Parts
                </Button>
              }
            />
            <MenuContent
              side="bottom"
              align="end"
              sideOffset={6}
              className="z-60 flex max-h-80 w-64 flex-col overflow-y-auto rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden"
            >
              {p.parts.map((x) => (
                <Item
                  key={`${x.from}-${x.name}`}
                  value={`${x.from}`}
                  onSelect={() => go(x.from + 1, "start")}
                  render={<MenuItem label={x.name} className="max-sm:h-11" />}
                />
              ))}
            </MenuContent>
          </Menu>
        )}
        <Choice
          label="Colour the lines by"
          value={p.mode}
          options={MODES}
          onChange={p.onMode}
          className="max-sm:hidden"
        />
        <span className="flex items-center max-sm:hidden">
          <IconButton
            size="xs"
            icon={SearchMd}
            label="Find in this file"
            aria-expanded={find !== null}
            onClick={() => {
              setFind(find === null ? "" : null);
              setHit(null);
            }}
          />
          <IconButton
            size="xs"
            icon={Copy01}
            label="Copy the whole file"
            onClick={() => p.onCopy("lines")}
          />
          {p.rawHref && (
            <IconButton size="xs" icon={File06} label="Open the raw file" href={p.rawHref} />
          )}
        </span>
        <span role="status" className="sr-only">
          {p.copied ?? ""}
        </span>
        {p.copied && (
          <span aria-hidden className="type-small-13 text-secondary">
            {p.copied}
          </span>
        )}
      </div>
      {find !== null && (
        <div className="flex items-center gap-3 border-b border-line-default px-6 py-2">
          <SearchField
            label="Find in this file"
            value={find}
            autoFocus
            onChange={(v) => {
              setFind(v);
              setHit(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
              if (e.key === "Escape") setFind(null);
            }}
          />
          <span role="status" className="type-small-13 text-secondary">
            {find.trim() === ""
              ? "Enter goes to the next"
              : matches.length === 0
                ? "Not in this file"
                : `${hit === null ? 0 : matches.indexOf(hit) + 1} of ${num(matches.length)} lines`}
          </span>
        </div>
      )}
      <div
        ref={box}
        className="flex h-[clamp(30rem,calc(100dvh-18.5rem),55.75rem)] min-w-0 max-sm:h-88"
      >
        {total > 1 && (
          <div
            className={cx(
              "shrink-0 overflow-hidden border-r border-line-subtle pl-3 max-md:hidden",
              p.parts.length ? "w-41" : "w-16",
            )}
          >
            <Core
              runs={runs}
              parts={p.parts}
              now={new Date(p.now * 1000).getUTCFullYear()}
              view={[shown[0] - 1, shown[1]]}
              onView={(from) => go(from + 1, "start")}
              label="The whole file, from its first line to its last"
              height={height}
              width={p.parts.length ? 152 : 52}
            />
          </div>
        )}
        <CodeView
          lines={p.lines}
          tokens={p.tokens}
          tone={tone}
          notes={p.notes}
          chosen={hit === null ? p.chosen : [hit, hit]}
          onChoose={choose}
          lineHref={p.lineHref}
          onShown={onShown}
          jump={jump}
          label={p.label}
          className="min-w-0 flex-1"
        />
      </div>
      <Keys {...p} />
    </div>
  );
}

function Keys({ colours, mode, fresh }: CodePanelProps) {
  if (mode === "plain") return null;
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-default px-6 py-2 type-small-13 text-secondary max-sm:border-t-0 max-sm:px-4 max-sm:type-body-14">
      {colours.state === "loading" && <span role="status">Reading who wrote each line…</span>}
      {colours.state === "none" && (
        <>
          <span role="status">{colours.words}</span>
          {colours.retry && (
            <button
              type="button"
              onClick={colours.retry}
              className="min-h-8 cursor-pointer text-primary hov:underline"
            >
              Try again
            </button>
          )}
        </>
      )}
      {colours.state === "ready" && (
        <>
          <span className="text-tertiary">{mode === "year" ? "Written in" : "Written by"}</span>
          {colours.painted.legend.map((l) => (
            <span key={l.label} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-2.5 rounded-[2px]"
                style={{ background: `var(--${l.token})` }}
              />
              {l.label}
            </span>
          ))}
          {mode === "year" && fresh !== null && (
            <span className="ml-auto max-sm:ml-0">
              {Math.round(fresh * 100)}% is from this year
            </span>
          )}
        </>
      )}
    </div>
  );
}
