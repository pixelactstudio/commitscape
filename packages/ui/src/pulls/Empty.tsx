import { useQuery } from "@tanstack/react-query";
import { OVERVIEW_TOP, type Overview, type PullBoard } from "@commitscape/data";
import { Button, Spinner } from "../ds";
import { dataQuery, useSource } from "../data";
import { grouped } from "../format";
import { useGit } from "../git/source";
import type { Route } from "../route";
import { NEW_TAB } from "./links";
import { readingWords } from "./ReadingLine";
import { spelled } from "./time";

const DOTS: [number, number][] = [
  [50, 1],
  [110, 1],
  [130, 2],
  [190, 1],
  [250, 3],
  [270, 2],
  [350, 1],
  [430, 2],
  [450, 1],
  [570, 1],
  [670, 1],
  [730, 2],
];

const STEPS = [
  ["Who acts next", "Yours first, then what waits for somebody else."],
  ["How long each has waited", "A dot for every open one, on a line from an hour to a year."],
  ["What to know before a review", "Which files change often, and which usually change together."],
] as const;

function Head({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="type-title-28 text-balance text-primary">{title}</h2>
      <p className="type-body-14 text-secondary">{text}</p>
    </div>
  );
}

function Explained() {
  return (
    <>
      <svg
        viewBox="0 0 760 82"
        aria-hidden
        className="mt-9 h-auto w-full max-w-190 max-sm:mt-0"
        preserveAspectRatio="xMidYMax meet"
      >
        {DOTS.flatMap(([x, n]) =>
          Array.from({ length: n }, (_, k) => (
            <circle
              key={`${x}-${k}`}
              cx={x}
              cy={72 - k * 20}
              r={7.5}
              fill="none"
              strokeDasharray="2.4 2"
              className="stroke-line-control"
            />
          )),
        )}
        <path d="M0 81.5H760" className="stroke-line-strong" />
      </svg>
      <ol className="flex flex-col gap-5">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex items-start gap-4">
            <span
              aria-hidden
              className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong type-small-13 text-secondary"
            >
              {i + 1}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="type-body-14-medium text-primary">{title}</span>
              <span className="type-body-14 text-secondary">{text}</span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

const WRAP = "flex flex-col gap-10 p-14 max-sm:gap-8 max-sm:px-4 max-sm:py-6";

/** What stands in place of the pull requests when there are none: not read yet, none ever, none open, or no such number. */
export function EmptyPulls({
  board,
  missing,
  route,
}: {
  board?: PullBoard;
  missing?: number;
  route: Route;
}) {
  const git = useGit();
  const source = useSource();
  const overview = useQuery(
    dataQuery<Overview>(source, "/api/overview", { window: "all", top: OVERVIEW_TOP }),
  );
  const name = source.meta.name.split("/").at(-1) ?? "This repository";
  if (missing !== undefined)
    return (
      <div className={WRAP}>
        <Head
          title={`No pull request #${missing}`}
          text="GitHub has no pull request with that number here. It may be an issue."
        />
        <span>
          <Button href={`${git.github}/pull/${missing}`} {...NEW_TAB}>
            #{missing} on GitHub
          </Button>
        </span>
      </div>
    );
  if (!board || !board.read) {
    const reading = board?.reading;
    const going = !!reading?.going;
    return (
      <div className={WRAP}>
        <Head
          title="Pull requests not read yet"
          text={
            going
              ? "They are being read from GitHub now, the open ones first, and show here as they come."
              : "They are read from GitHub after a Build, and show here once they are."
          }
        />
        {reading && (
          <p
            role="status"
            className="flex items-center gap-2.5 type-body-14 text-secondary"
          >
            {going && <Spinner size={16} />}
            {readingWords(reading)}
          </p>
        )}
        <Explained />
      </div>
    );
  }
  const { merged, closed } = board.counts;
  if (merged + closed === 0) {
    const data = overview.data?.data;
    const sized = data
      ? `${name} has ${spelled(data.commits)} ${data.commits === 1 ? "commit" : "commits"} and ${spelled(data.active_people)} ${data.active_people === 1 ? "person" : "people"}. `
      : "";
    return (
      <div className={WRAP}>
        <Head title="No pull request yet" text={`${sized}Nobody has asked to change it.`} />
        <Explained />
      </div>
    );
  }
  return (
    <div className={WRAP}>
      <Head
        title="No open pull request"
        text={`Nothing waits. ${grouped(merged)} ${merged === 1 ? "was" : "were"} merged and ${grouped(closed)} closed without a merge.`}
      />
      <span>
        <Button href={git.href({ ...route, screen: "pulls", state: "merged", pr: undefined })}>
          See the merged ones
        </Button>
      </span>
    </div>
  );
}
