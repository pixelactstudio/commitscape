export type Slice = {
  value: number;
  figure: string;
  words: string;
  tone: string;
  flat?: boolean;
  ink?: string;
};

/** One whole cut into its parts, each as wide as its share, with its number and words under it. */
export function PartedBar({ parts, label }: { parts: readonly Slice[]; label: string }) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <ul aria-label={label} className="m-0 flex list-none items-start gap-0.75 p-0">
      {shown.map((p) => (
        <li key={p.words} className="flex min-w-24 flex-col" style={{ flex: `${p.value} 1 0` }}>
          <span aria-hidden className="flex h-5 items-end">
            <span
              className={p.flat ? "h-1.5 w-full rounded-[1px]" : "h-5 w-full rounded-[2px]"}
              style={{ background: `var(--${p.tone})` }}
            />
          </span>
          <span className="mt-2 flex min-w-0 flex-col pr-2">
            <span
              className="type-body-14-medium whitespace-nowrap"
              style={{ color: `var(--${p.ink ?? "text-primary"})` }}
            >
              {p.figure}
            </span>
            <span className="type-small-13 text-secondary">{p.words}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
