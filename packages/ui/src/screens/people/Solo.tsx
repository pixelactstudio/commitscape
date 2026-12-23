import type { ReactNode } from "react";
import { NotReadYet, Person } from "../../ds";
import { SmallHill } from "../../drawings";
import { grouped } from "../../format";
import type { Row } from "./lines";
import { inWindow, spelled } from "./words";

export type SoloProps = {
  person: Row;
  window: string;
  days: number[] | null;
  folders: number;
  files: number;
  reviews: number | null;
  href: string | undefined;
};

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-1.5 p-6 max-sm:p-4">
      <dt className="type-small-13 text-secondary">{label}</dt>
      <dd className="type-figure-28 text-primary">{value}</dd>
      <dd className="type-body-14 text-secondary">{note}</dd>
    </div>
  );
}

function Kept({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 p-6 max-sm:p-4">
      <div className="flex flex-col gap-1">
        <h3 className="type-heading-16 text-secondary">{title}</h3>
        <p className="type-body-14 text-tertiary">{note}</p>
      </div>
      {children}
    </section>
  );
}

/** A repository one person made: their year, and what a second person would add. */
export function Solo({ person, window, days, folders, files, reviews, href }: SoloProps) {
  const you = person.you;
  const active = person.state === "active";
  const who = you ? "You" : person.name;
  const day = days?.filter((v) => v > 0).length ?? 0;
  return (
    <>
      <div className="flex flex-col gap-1 px-6 pt-7 pb-6 max-sm:px-4">
        <h2 className="type-title-28 text-balance text-primary">{who} made every commit here</h2>
        <p className="type-body-14 text-secondary">
          {grouped(person.inWindow || person.commits)}{" "}
          {person.inWindow || window === "all" ? inWindow(window) : "in all"}
          {day > 0 ? `, on ${grouped(day)} ${day === 1 ? "day" : "days"}` : ""}. Nobody else has
          changed a line.
        </p>
      </div>
      <div className="flex items-center gap-6 border-b border-line-default px-6 pt-2 pb-7 max-sm:flex-col max-sm:items-start max-sm:px-4">
        <div className="flex w-50 shrink-0">
          <Person
            name={person.name}
            login={person.login}
            who={you ? "you" : "somebody"}
            size={32}
            detail={folders > 1 ? `All ${spelled(folders)} folders` : undefined}
            href={href}
          />
        </div>
        <div className="min-w-0 flex-1 max-sm:w-full">
          {days && (
            <SmallHill
              label={`${who}: commits over the Window`}
              days={days}
              you={you}
              height={120}
            />
          )}
        </div>
        <span className="w-20 shrink-0 text-right type-figure-20 text-primary max-sm:text-left">
          {grouped(person.inWindow)}
        </span>
      </div>
      <dl className="grid border-b border-line-default sm:grid-cols-3 sm:divide-x sm:divide-line-default max-sm:divide-y max-sm:divide-line-default">
        <Figure
          label="Bus Factor"
          value="1"
          note={`Everything here is known by one person: ${you ? "you" : person.name}.`}
        />
        <Figure
          label="Reviews"
          value={reviews ? grouped(reviews) : "None"}
          note="A review needs a second person."
        />
        <Figure
          label="Files without an Active owner"
          value={active ? "None" : grouped(files)}
          note={
            active
              ? `All of them are ${you ? "yours, and you are" : `theirs, and they are`} Active.`
              : `${who} ${you ? "have" : "has"} not committed for ${person.state === "gone" ? "a year" : "six months"}.`
          }
        />
      </dl>
      <div className="flex max-lg:flex-col max-sm:hidden">
        <div className="min-w-0 flex-1">
          <Kept title="Who did how much" note="Drawn when a second person commits.">
            <NotReadYet shape="river" />
          </Kept>
        </div>
        <div className="border-line-default max-lg:border-t lg:w-117 lg:border-l">
          <Kept title="Who reviews whom" note="Drawn after the first review.">
            <NotReadYet shape="strata" />
          </Kept>
        </div>
      </div>
    </>
  );
}
