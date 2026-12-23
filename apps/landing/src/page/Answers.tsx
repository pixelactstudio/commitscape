import type { ReactNode } from "react";
import { Waits } from "@commitscape/ui/drawings";
import { compact } from "@commitscape/ui/format";
import { HOLDERS, IDLE_PULLS, LINES, NOBODY_SHARE, OPEN_PULLS } from "./atlas";
import { Fit } from "./Fit";
import { TwoHills } from "./TwoHills";

function Asked({
  asks,
  title,
  note,
  short,
}: {
  asks: string;
  title: string;
  note?: string;
  short?: string;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="type-body-14 text-secondary">{asks}</p>
      <div className="flex flex-col gap-1">
        <h3 className="type-heading-20 text-primary">{title}</h3>
        {note && <p className="type-body-14 text-secondary max-sm:hidden">{note}</p>}
        {short && <p className="type-body-14 text-secondary sm:hidden">{short}</p>}
      </div>
    </div>
  );
}

function Box({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`flex min-w-0 flex-col justify-between gap-7 p-8 max-sm:gap-4 max-sm:p-4 ${className ?? ""}`}
    >
      {children}
    </div>
  );
}

const TONES = [
  "bg-data-amount-6",
  "bg-data-amount-5",
  "bg-data-amount-4",
  "bg-data-amount-3",
  "bg-data-amount-2",
  "border-[1.5px] border-line-control bg-surface-sunken",
];

const waits = `${IDLE_PULLS} of ${OPEN_PULLS.length} open pull requests have not moved for 90 days`;

function Wall({
  parts,
  tall,
}: {
  parts: { name: string; share: number; lines: number; tone: string }[];
  tall: string;
}) {
  return (
    <ul aria-label="Who looks after the code" className="flex w-full gap-[3px]">
      {parts.map((p) => (
        <li key={p.name} className="flex min-w-0 flex-col gap-2" style={{ flex: `${p.lines} 1 0` }}>
          <span aria-hidden className={`rounded-[3px] ${tall} ${p.tone}`} />
          <span className="flex flex-col type-small-13 whitespace-nowrap">
            <span className="text-primary">{p.name}</span>
            <span className="text-secondary">{p.share}%</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const wide = HOLDERS.map((p, i) => ({ ...p, tone: TONES[i]! }));
const [jordan, priya, maya, riley, others, nobody] = wide;
const narrow = [
  jordan!,
  priya!,
  maya!,
  {
    ...others!,
    lines: others!.lines + riley!.lines,
    share: Math.round(((others!.lines + riley!.lines) * 100) / LINES),
  },
  { ...nobody!, name: "Nobody" },
];

/** Three questions about atlas and what was found: a still picture, not a Report one can use. */
export function Answers() {
  return (
    <section aria-labelledby="answers" className="bg-data-amount-1">
      <div className="mx-auto flex w-full max-w-360 flex-col gap-9 px-4 pt-8 pb-12 sm:px-8 sm:pt-14 sm:pb-22 max-sm:gap-6 xl:px-30">
        <div className="flex flex-col gap-2.5">
          <h2 id="answers" className="type-title-28 text-primary sm:type-display-40">
            Three questions, answered for atlas
          </h2>
          <p className="type-body-16 text-secondary sm:type-body-18">
            <span className="max-sm:hidden">Found in its commits and pull requests. </span>
            Every repository gets its own answers.
          </p>
        </div>
        <div className="overflow-hidden rounded-xl border border-line-default bg-surface-sheet">
          <Box>
            <Asked
              asks="What happened?"
              title="Render passed router in August"
              note="Commits a week in the two busiest folders over 12 months. A dotted line is a release."
              short="Commits a week in the two busiest folders over 12 months. Router is the pale one."
            />
            <div className="max-sm:hidden">
              <TwoHills />
            </div>
            <div className="sm:hidden">
              <TwoHills small />
            </div>
          </Box>
          <div className="grid border-t border-line-default lg:min-h-84.5 lg:grid-cols-2">
            <Box className="lg:pb-2.5">
              <Asked
                asks="What waits, and for how long?"
                title={waits}
                note="A dot is one pull request, further right the longer it has waited."
              />
              <Fit
                width={535}
                height={158}
                label={`${waits}, a dot each`}
                className="max-sm:hidden"
              >
                <Waits
                  items={OPEN_PULLS}
                  label={waits}
                  width={535}
                  height={136}
                  max={10500}
                  dot={15}
                  still
                />
              </Fit>
              <Fit width={326} height={102} label={`${waits}, a dot each`} className="sm:hidden">
                <Waits
                  items={OPEN_PULLS}
                  label={waits}
                  width={326}
                  height={80}
                  max={10500}
                  dot={10}
                  still
                />
              </Fit>
            </Box>
            <Box className="border-line-default max-lg:border-t lg:border-l lg:pb-9">
              <Asked
                asks="Who looks after it?"
                title={`Nobody looks after ${NOBODY_SHARE}% of the code any more`}
                note={`All ${compact(LINES)} lines, by the person who made most of the commits in each file.`}
              />
              <div className="max-sm:hidden">
                <Wall parts={wide} tall="h-22" />
              </div>
              <div className="sm:hidden">
                <Wall parts={narrow} tall="h-14" />
              </div>
            </Box>
          </div>
        </div>
      </div>
    </section>
  );
}
