import { MAYA_WEEKS } from "@commitscape/ui/atlas/drawings";
import { HillEdge } from "@commitscape/ui/drawings";
import { TERRAIN } from "@commitscape/ui/words";
import { Fit } from "./Fit";
import { FINDINGS, NARROW, WIDE } from "./Pictures";

export type Question = { id: string; page: string; asks: string; onPhone: boolean };

export const QUESTIONS: Question[] = [
  {
    id: "overview",
    page: "Overview",
    asks: "What is this, and what do I look at first?",
    onPhone: false,
  },
  { id: "pulls", page: "Pull requests", asks: "Whose turn is it?", onPhone: true },
  { id: "terrain", page: TERRAIN, asks: "What does all of it look like?", onPhone: false },
  { id: "people", page: "People", asks: "Who built this, and who is still here?", onPhone: true },
  { id: "activity", page: "Activity", asks: "What happened, and when?", onPhone: true },
  { id: "commits", page: "Commits", asks: "Where is the change that did this?", onPhone: false },
  { id: "branches", page: "Branches", asks: "What is unfinished, and what can go?", onPhone: true },
  { id: "releases", page: "Releases", asks: "What is out, and what waits?", onPhone: false },
  { id: "risk", page: "Risk", asks: "What if somebody left?", onPhone: true },
  {
    id: "deps",
    page: "Dependencies",
    asks: "What needs us, and how far behind is it?",
    onPhone: true,
  },
];

const FIRST = "branches";

const picked = `.pages:has([data-question=ID] :checked) [data-view=ID]{visibility:visible}`;
const pointed = `.pages:has([data-question=ID]:hover) [data-view=ID]{visibility:visible}`;
const each = (rule: string) => QUESTIONS.map((q) => rule.replaceAll("ID", q.id)).join("");

/** Which picture shows: the one picked, and under a mouse the one pointed at. No script needed. */
const CSS = [
  `[data-view]:not([data-view=${FIRST}]){visibility:hidden}`,
  `.pages:has(:checked) [data-view]{visibility:hidden}`,
  each(picked),
  `@media (hover:hover){.pages:has([data-question]:hover) [data-view]{visibility:hidden}${each(pointed)}}`,
].join("");

function List() {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
      <legend className="sr-only">A page for each question</legend>
      {QUESTIONS.map((q) => (
        <label
          key={q.id}
          data-question={q.id}
          className={`flex cursor-pointer flex-col justify-center border-t border-line-strong py-2 has-checked:border-t-0 has-checked:border-l-[3px] has-checked:border-l-primary has-checked:pl-3.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--text-primary) max-sm:min-h-12 max-sm:py-2.5 ${q.onPhone ? "" : "max-sm:hidden"}`}
        >
          <input
            type="radio"
            name="question"
            value={q.id}
            defaultChecked={q.id === FIRST}
            className="peer sr-only"
          />
          <span className="type-body-14 text-primary peer-checked:type-body-14-medium max-sm:type-body-16 max-sm:peer-checked:type-body-16-medium">
            {q.asks}
          </span>
          <span className="type-small-13 text-secondary">{q.page}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** A page for each question, and the one picked beside it at its own size. */
export function Questions() {
  return (
    <section aria-labelledby="questions" className="pages overflow-hidden bg-surface-selected">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="mx-auto grid w-full max-w-360 gap-6 px-4 pt-12 pb-10 sm:px-8 sm:pt-18 sm:pb-0 lg:grid-cols-[380px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-17 lg:gap-y-7 xl:px-30">
        <h2 id="questions" className="type-title-28 text-balance text-primary sm:type-display-40">
          Each page answers one question
        </h2>
        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-6">
          <div className="grid max-sm:hidden sm:max-lg:-mr-8 xl:w-[calc(100%+9.25rem)] min-[95rem]:[mask-image:linear-gradient(to_right,black_82%,transparent)]">
            {QUESTIONS.map((q) => (
              <div key={q.id} data-view={q.id} className="min-w-0 [grid-area:1/1]">
                <Fit
                  width={900}
                  height={716}
                  label={`The ${q.page} page of northwind/atlas: ${FINDINGS[q.id as keyof typeof FINDINGS] ?? q.asks}`}
                  className="max-w-225"
                >
                  {WIDE[q.id]}
                </Fit>
              </div>
            ))}
          </div>
          <div className="mx-auto grid max-w-120 sm:hidden">
            {QUESTIONS.filter((q) => q.onPhone).map((q) => (
              <div key={q.id} data-view={q.id} className="min-w-0 [grid-area:1/1]">
                <Fit
                  width={358}
                  height={546}
                  label={`The ${q.page} page of northwind/atlas: ${FINDINGS[q.id as keyof typeof FINDINGS] ?? q.asks}`}
                >
                  {NARROW[q.id]}
                </Fit>
              </div>
            ))}
          </div>
        </div>
        <List />
      </div>
    </section>
  );
}

/** The two edges of land on either side of the questions, each the commits of a history. */
export function Edge() {
  return (
    <div aria-hidden className="bg-surface-selected">
      <div className="max-sm:hidden">
        <HillEdge weeks={MAYA_WEEKS} height={96} />
      </div>
      <div className="sm:hidden">
        <HillEdge weeks={MAYA_WEEKS} height={56} />
      </div>
    </div>
  );
}
