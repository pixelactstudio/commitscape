import { short } from "./format";
import { paint, sum } from "./math";
import { ageWords, periodTones, type AgePlace } from "./codeAgeLayout";

export type CodeAgeListProps = {
  labels: string[];
  whole: number[];
  places: AgePlace[];
  onSelect?: (id: string) => void;
};

/** The age of the code on a phone: the bars of the periods, then a row of equal length for each folder, its oldest lines first. */
export function CodeAgeList({ labels, whole, places, onSelect }: CodeAgeListProps) {
  const tones = periodTones(whole.length);
  const most = Math.max(1, ...whole);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div
          role="img"
          aria-label={`Lines still there by period, from ${labels[0]} to ${labels.at(-1)}`}
          className="flex h-28 items-end gap-px"
        >
          {whole.map((v, i) => (
            <span
              key={labels[i]}
              className="min-w-px flex-1 rounded-t-[1px]"
              style={{
                height: `${Math.max(v > 0 ? 2 : 0, (v / most) * 100)}%`,
                background: paint(tones[i]!),
              }}
            />
          ))}
        </div>
        <div className="flex justify-between type-body-14 text-tertiary">
          <span>{labels[0]}</span>
          <span>{labels.at(-1)}</span>
        </div>
      </div>
      <ul className="flex flex-col gap-4">
        {places.map((p) => {
          const total = sum(p.lines);
          const inner = (
            <>
              <span className="flex w-full items-baseline gap-3">
                <span className="min-w-0 flex-1 truncate type-body-16 text-primary">{p.name}</span>
                <span className="type-body-16-medium text-primary">
                  {Math.round((p.before / Math.max(1, total)) * 100)}%
                </span>
                <span className="text-right type-body-14 whitespace-nowrap text-tertiary">
                  of {short(total)}
                </span>
              </span>
              <span className="mt-1.5 flex h-3 w-full gap-px" aria-hidden="true">
                {p.lines.map((v, i) =>
                  v > 0 ? (
                    <span
                      key={labels[i]}
                      className="min-w-px"
                      style={{ flexGrow: v, background: paint(tones[i]!) }}
                    />
                  ) : null,
                )}
              </span>
              {p.middle !== null && (
                <span className="mt-1 type-body-14 text-tertiary">
                  Middle line {ageWords(p.middle)} old
                </span>
              )}
            </>
          );
          return (
            <li key={p.id}>
              {onSelect && p.id !== "more" ? (
                <button
                  type="button"
                  className="flex min-h-11 w-full flex-col items-start text-left"
                  onClick={() => onSelect(p.id)}
                >
                  {inner}
                </button>
              ) : (
                <span className="flex flex-col">{inner}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
