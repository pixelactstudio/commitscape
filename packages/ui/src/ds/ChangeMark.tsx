import { grouped } from "../format";

/** How much of a change is added lines, as five squares. */
export function ChangeMark({ added, removed }: { added: number; removed: number }) {
  const all = added + removed;
  const full =
    all === 0
      ? 0
      : Math.min(removed > 0 ? 4 : 5, Math.max(added > 0 ? 1 : 0, Math.round((added / all) * 5)));
  const words = `${grouped(added)} lines added, ${grouped(removed)} removed`;
  return (
    <svg
      width="34"
      height="8"
      viewBox="0 0 34 8"
      role="img"
      aria-label={words}
      className="shrink-0"
    >
      <title>{words}</title>
      {[0, 1, 2, 3, 4].map((i) =>
        i < full ? (
          <rect
            key={i}
            x={i * 7}
            y="1"
            width="6"
            height="6"
            rx="1"
            className="fill-data-amount-4"
          />
        ) : (
          <rect
            key={i}
            x={i * 7 + 0.5}
            y="1.5"
            width="5"
            height="5"
            rx="1"
            fill="none"
            className="stroke-line-control"
          />
        ),
      )}
    </svg>
  );
}
