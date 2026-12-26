import { useQuery } from "@tanstack/react-query";
import type { DataSource, File, FileFacts } from "@commitscape/data";
import { dataQuery } from "../data";
import { cx } from "../ds/cx";
import { useNow } from "../ds/now";
import { Shortcut } from "../ds/Shortcut";
import { date, grouped } from "../format";
import { whenWords } from "../places/words";
import { TERRAIN } from "../words";

const BARS = { width: 276, height: 56 };

const SPANS: Record<string, string> = {
  "30d": " in 30 days",
  "90d": " in 90 days",
  "1y": " in 12 months",
  all: "",
};

const lastWords = (at: number, now: number) =>
  now - at < 60 * 86_400 ? whenWords(at, now) : date(at);

/** A file found, beside the answers: its weeks, who holds it, when it last changed, its lines and what usually changes with it. */
export function FilePreview({
  source,
  path,
  window,
  me,
  onMap,
  onCopy,
}: {
  source: DataSource;
  path: string;
  window: string;
  me: number | undefined;
  onMap?: () => void;
  onCopy: () => void;
}) {
  const now = useNow();
  const facts = useQuery(dataQuery<FileFacts>(source, "/api/file/facts", { path, window, id: me }))
    .data?.data;
  const file = useQuery(dataQuery<File>(source, "/api/file", { path, window })).data?.data;
  const at = path.lastIndexOf("/");
  const owner = file?.owners[0];
  const partner = file?.coupled[0]?.path;
  const rows: [string, string | undefined][] = [
    ["Main owner", owner && (owner.person.id === me ? "You" : owner.person.name)],
    [
      "Last change",
      facts?.last
        ? `${lastWords(facts.last.time, now)}${
            facts.last.person
              ? `, by ${facts.last.person.id === me ? "you" : facts.last.person.name}`
              : ""
          }`
        : undefined,
    ],
    ["Lines", file?.lines === undefined || file.lines === null ? undefined : grouped(file.lines)],
    ["Usually changes with", partner?.slice(partner.lastIndexOf("/") + 1)],
  ];
  return (
    <>
      <div className="flex flex-col gap-0.5">
        <span className="type-heading-16 break-words text-primary">{path.slice(at + 1)}</span>
        {at > 0 && (
          <span className="type-small-13 break-words text-tertiary">{path.slice(0, at)}</span>
        )}
      </div>
      <div className="flex min-h-19 flex-col gap-2">
        {facts && (
          <>
            <Bars counts={facts.counts} mine={facts.yours?.counts} />
            <span className="type-small-13 text-secondary">
              {grouped(facts.commits)} {facts.commits === 1 ? "commit" : "commits"}
              {SPANS[window] ?? " in the Window"}
              {facts.yours ? `, ${grouped(facts.yours.commits)} of them yours` : ""}
            </span>
          </>
        )}
      </div>
      <dl className="flex flex-col gap-2.5 border-t border-line-default pt-4">
        {rows.map(([label, value]) =>
          value === undefined ? null : (
            <div key={label} className="flex gap-3">
              <dt className="w-24 shrink-0 type-body-14 text-secondary">{label}</dt>
              <dd className="min-w-0 flex-1 type-body-14 break-words text-primary">{value}</dd>
            </div>
          ),
        )}
      </dl>
      <div className="flex flex-col items-start gap-2.5 border-t border-line-default pt-4">
        {onMap && <Act keys="Alt M" word={`Show it on ${TERRAIN}`} onClick={onMap} />}
        <Act keys="Alt Y" word="Copy its path" onClick={onCopy} />
      </div>
    </>
  );
}

function Act({ keys, word, onClick }: { keys: string; word: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx("flex cursor-pointer items-center gap-2 type-small-13 text-secondary")}
    >
      <Shortcut>{keys}</Shortcut>
      {word}
    </button>
  );
}

function Bars({
  counts,
  mine,
}: {
  counts: readonly number[];
  mine: readonly number[] | undefined;
}) {
  const top = Math.max(1, ...counts);
  const step = BARS.width / Math.max(1, counts.length);
  const tall = (n: number) => (n / top) * BARS.height;
  return (
    <svg width={BARS.width} height={BARS.height} aria-hidden>
      <rect y={BARS.height - 1} width={BARS.width} height={1} className="fill-line-default" />
      {counts.map((n, i) => (
        <g key={i}>
          <rect
            x={i * step}
            y={BARS.height - tall(n)}
            width={Math.max(1, step - 1)}
            height={tall(n)}
            className="fill-data-amount-4"
          />
          <rect
            x={i * step}
            y={BARS.height - tall(mine?.[i] ?? 0)}
            width={Math.max(1, step - 1)}
            height={tall(mine?.[i] ?? 0)}
            className="fill-data-you"
          />
        </g>
      ))}
    </svg>
  );
}
