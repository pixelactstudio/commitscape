import type { ReactNode } from "react";
import type { BuildProgress } from "@commitscape/data";
import { cx } from "../ds/cx";
import { Fact } from "../ds/Fact";
import { Notice, type NoticeKind } from "../ds/Notice";
import { NotReadYet, type NotReadShape } from "../ds/NotReadYet";
import { SkeletonRow } from "../ds/SkeletonRow";
import { BuildBar } from "./BuildBar";

export type FirstReadProblem = {
  kind: NoticeKind;
  words: string;
  action?: { label: string; onClick?: () => void; href?: string } | undefined;
};

export type FirstReadProps = {
  name: string;
  description: string | null;
  facts: { value: string; label: string }[];
  about: { name: string; value: string; detail: string }[];
  progress: BuildProgress | null | undefined;
  busy: boolean;
  left?: string | null;
  problem?: FirstReadProblem | null;
};

const PLACES = ["Commits", "People", "Lines added", "Pull requests merged"];

function Kept({
  title,
  why,
  shape,
  className,
  id,
}: {
  id: string;
  title: string;
  why: string;
  shape: NotReadShape;
  className: string;
}) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4.5 p-6 max-sm:p-4">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="type-heading-16 text-secondary">
          {title}
        </h2>
        <p className="type-body-14 text-tertiary">{why}</p>
      </div>
      <NotReadYet shape={shape} className={className} />
    </section>
  );
}

function Row({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="flex flex-col border-b border-line-default xl:flex-row">
      <div className="min-w-0 flex-1">{children}</div>
      <aside className="shrink-0 border-line-default max-sm:hidden max-xl:border-t xl:w-85 xl:border-l">
        {aside}
      </aside>
    </div>
  );
}

/** A repository before its first Report: what GitHub says of it, the Build step by step, and a kept place for everything that will come, so nothing moves when it does. */
export function FirstRead({
  name,
  description,
  facts,
  about,
  progress,
  busy,
  left = null,
  problem,
}: FirstReadProps) {
  return (
    <div className="flex flex-col">
      {problem && (
        <Notice kind={problem.kind} action={problem.action} wrap>
          {problem.words}
        </Notice>
      )}
      <div className="flex items-end gap-8 border-b border-line-default px-6 pt-7 pb-6 max-sm:px-4 max-sm:pt-4 max-sm:pb-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h2 className="type-title-28 break-words text-primary sm:type-title-36">{name}</h2>
          {description && (
            <p className="type-body-16 text-secondary sm:type-body-14">{description}</p>
          )}
        </div>
        <dl className="flex shrink-0 gap-8 max-lg:hidden">
          {facts.map((f) => (
            <div key={f.label} className="flex flex-col-reverse gap-0.5">
              <dt className="type-small-13 text-tertiary">{f.label}</dt>
              <dd className="type-body-14-medium text-primary">{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {busy && (
        <>
          <BuildBar progress={progress} left={left} />
          <Row
            aside={
              <>
                <section aria-labelledby="first-look" className="pb-2">
                  <h2 id="first-look" className="px-6 pt-6 pb-2 type-heading-16 text-primary">
                    Look at first
                  </h2>
                  <p className="flex gap-2.5 px-6 pt-2.5 pb-3.5 type-small-13 text-secondary">
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="none"
                      aria-hidden
                      className="mt-0.5 shrink-0"
                    >
                      <circle
                        cx="6"
                        cy="6"
                        r="5"
                        strokeWidth="1.5"
                        strokeDasharray="2.4 2"
                        className="stroke-line-control"
                      />
                    </svg>
                    What stands out shows here, the first of it when the history is read.
                  </p>
                </section>
                {about.length > 0 && (
                  <section
                    aria-labelledby="first-about"
                    className="flex flex-col gap-3.5 border-t border-line-default p-6"
                  >
                    <h2 id="first-about" className="type-heading-16 text-primary">
                      About
                    </h2>
                    <dl className="flex flex-col gap-3.5">
                      {about.map((f) => (
                        <Fact key={f.name} name={f.name} value={f.value} detail={f.detail} />
                      ))}
                    </dl>
                  </section>
                )}
              </>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-4" role="status" aria-label="Loading">
              {PLACES.map((label, i) => (
                <div
                  key={label}
                  className={cx(
                    "flex h-22 flex-col gap-1 border-b border-line-default pt-4 pl-6 max-sm:pl-4",
                    i > 1 && "max-sm:border-b-0",
                  )}
                >
                  <span className="truncate type-body-14 text-secondary">{label}</span>
                  <span className="flex h-8 items-center">
                    <span className="h-4.5 w-21 rounded-sm bg-data-track" />
                  </span>
                </div>
              ))}
            </div>
            <Kept
              id="kept-folders"
              title="Commits a week in each folder"
              why="Here as soon as the history is read."
              shape="hills"
              className="h-75"
            />
          </Row>
          <div className="max-sm:hidden">
            <Row
              aside={
                <section aria-labelledby="kept-who" className="flex flex-col gap-3 pt-6 pb-4">
                  <h2 id="kept-who" className="px-6 type-heading-16 text-secondary">
                    Who made it
                  </h2>
                  <div>
                    {[0, 1, 2, 3, 4].map((i) => (
                      <SkeletonRow key={i} />
                    ))}
                  </div>
                </section>
              }
            >
              <Kept
                id="kept-people"
                title="Commits a week by person"
                why="Here as soon as the history is read."
                shape="river"
                className="h-55"
              />
            </Row>
          </div>
          <Kept
            id="kept-age"
            title="How old the code is"
            why="Here when every line has a date."
            shape="strata"
            className="h-47.5"
          />
        </>
      )}
    </div>
  );
}
