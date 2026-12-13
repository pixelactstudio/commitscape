import { useMemo, useState, type ReactNode } from "react";
import { SecHead, Segmented, cx } from "@commitscape/ui/sheet";
import { cardSrc } from "#/lib/markdown";
import type { CardChoice } from "./types";

/** Every Card in groups, a tile each on a sunken well, the one open in the editor marked; picking one opens it there. */
export function Gallery({
  choices,
  value,
  query,
  mode,
  onPick,
  columns = 3,
  title,
  sub,
}: {
  choices: CardChoice[];
  value: string;
  query: string;
  mode: "light" | "dark";
  onPick: (id: string) => void;
  columns?: 2 | 3;
  title?: ReactNode;
  sub?: ReactNode;
}) {
  const groups = useMemo(() => {
    const out = new Map<string, CardChoice[]>();
    for (const c of choices)
      out.set(c.group ?? "Cards", [...(out.get(c.group ?? "Cards") ?? []), c]);
    return [...out.entries()];
  }, [choices]);
  const own = choices.find((c) => c.id === value)?.group ?? groups[0]?.[0] ?? "Cards";
  const [picked, setPicked] = useState<string | null>(null);
  const group = picked && groups.some(([g]) => g === picked) ? picked : own;
  const list = groups.find(([g]) => g === group)?.[1] ?? [];
  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      {title ? (
        <SecHead
          title={title}
          sub={sub}
          right={
            groups.length > 1 ? (
              <Segmented
                label="Kind of Card"
                value={group}
                onChange={setPicked}
                options={groups.map(([g]) => ({ value: g, label: g }))}
              />
            ) : undefined
          }
        />
      ) : (
        groups.length > 1 && (
          <div className="-mx-1 overflow-x-auto px-1 pb-1">
            <Segmented
              label="Kind of Card"
              value={group}
              onChange={setPicked}
              options={groups.map(([g, cards]) => ({ value: g, label: g, count: cards.length }))}
            />
          </div>
        )
      )}
      <div
        className={cx(
          "grid grid-cols-1 gap-x-6 gap-y-7 sm:grid-cols-2",
          columns === 3 && "xl:grid-cols-3",
        )}
      >
        {list.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={c.id === value}
            onClick={() => onPick(c.id)}
            className="plain-button focus-ring group flex min-w-0 flex-col gap-2.5 rounded-[14px] text-start"
          >
            <span
              className={cx(
                "grid h-[200px] w-full place-items-center overflow-hidden rounded-xl bg-sunken p-5 transition-shadow",
                c.id === value
                  ? "ring-2 ring-ink"
                  : "group-hover:ring-1 group-hover:ring-rule-strong",
              )}
            >
              <img
                src={cardSrc(c.url, "svg", mode, query)}
                alt=""
                width={c.width}
                height={c.height}
                loading="lazy"
                decoding="async"
                className="max-h-full w-auto max-w-full object-contain transition-transform duration-(--duration-base) group-hover:-translate-y-0.5"
              />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate t-body-m text-ink">{c.title}</span>
              <span className="line-clamp-2 t-small text-ink-3">{c.about}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
