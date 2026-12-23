import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "@untitledui/icons";
import { DIGEST_PATH, WEEK, type Digest } from "@commitscape/data";
import { useSection } from "../data";
import { Fact, IconButton, Notice, Pane, PaneHeader, PaneRow, SkeletonRow } from "../ds";
import { date, grouped, many } from "../format";
import { EntityLink, PersonLink } from "../entityLink";
import { pull, release } from "../to";
import type { ScreenProps } from "./props";

const ROWS = "flex flex-col divide-y divide-line-subtle";
const ROW = "flex min-h-11 items-center gap-3 type-body-14";
const LINK = "min-w-0 flex-1 truncate text-primary no-underline hover:underline";

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="type-body-14 text-secondary">{children}</p>
);

function Head({ d, go }: { d: Digest; go: ScreenProps["go"] }) {
  return (
    <div className="flex items-start gap-4 border-b border-line-default px-6 pt-7 pb-5 max-sm:px-4 max-sm:pt-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="type-title-28 text-balance text-primary">
          {d.commits === 0
            ? "No commits this week"
            : `${many(d.commits, "commit", "commits")} by ${many(d.people, "person", "people")} in a week`}
        </h2>
        <p className="type-body-14 text-secondary">
          The week of {date(d.from)}, Monday to Sunday in UTC, up to {date(d.to)}. Commits on the
          default branch, merges left out.
        </p>
      </div>
      <span className="flex shrink-0 gap-1">
        <IconButton
          icon={ChevronLeft}
          label="The week before"
          size="sm"
          onClick={() => go({ id: d.from - WEEK })}
        />
        <IconButton
          icon={ChevronRight}
          label="The week after"
          size="sm"
          disabled={d.from >= d.latest}
          onClick={() => go({ id: d.from + WEEK })}
        />
      </span>
    </div>
  );
}

function Work({ d }: { d: Digest }) {
  return (
    <Pane>
      <PaneHeader
        title={
          d.pulls
            ? `${many(d.pulls.merged, "pull request", "pull requests")} merged`
            : "Pull requests were not read"
        }
        note="The week in numbers."
      />
      <dl className="flex flex-col gap-3">
        <Fact name="Commits" value={grouped(d.commits)} />
        <Fact name="People" value={grouped(d.people)} />
        <Fact name="Releases" value={grouped(d.releases.length)} />
      </dl>
      {d.pulls_note && <p className="type-small-13 text-tertiary">{d.pulls_note}</p>}
      <p className="type-small-13 text-tertiary">{d.issues_note}</p>
    </Pane>
  );
}

function Newcomers({ d }: { d: Digest }) {
  const n = d.new_people.length;
  return (
    <Pane>
      <PaneHeader
        title={n === 0 ? "No first commits" : `${many(n, "person", "people")} made a first commit`}
        note="People whose first commit came this week."
      />
      {n > 0 && (
        <ul className={ROWS}>
          {d.new_people.map((p) => (
            <li key={p.person.id} className={ROW}>
              <PersonLink id={p.person.id} className={LINK}>
                {p.person.name}
              </PersonLink>
              <span className="type-small-13 text-tertiary">
                {many(p.commits, "commit", "commits")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Pane>
  );
}

function VitalsChange({ d }: { d: Digest }) {
  const v = d.vitals;
  const changed = v.now && v.before ? v.changes : [];
  return (
    <Pane>
      <PaneHeader
        title={
          changed.length === 0
            ? "Vitals"
            : `Vitals changed in ${many(changed.length, "way", "ways")}`
        }
        note="Read once a week, compared with the week before."
      />
      {!v.now ? (
        <Quiet>The Vitals were not read for this week.</Quiet>
      ) : !v.before ? (
        <Quiet>No reading of the week before to compare with: the first one is kept now.</Quiet>
      ) : changed.length === 0 ? (
        <Quiet>No change in status, Maintainers or Bus Factor.</Quiet>
      ) : (
        <ul className={ROWS}>
          {changed.map((c) => (
            <li key={c} className={`${ROW} text-primary`}>
              {c}
            </li>
          ))}
        </ul>
      )}
    </Pane>
  );
}

function Shipped({ d }: { d: Digest }) {
  const list = d.pulls?.list ?? [];
  return (
    <Pane className="border-b border-line-default">
      <PaneHeader title="Merged and released" />
      {d.releases.length === 0 && list.length === 0 ? (
        <Quiet>Nothing merged or released this week.</Quiet>
      ) : (
        <ul className={ROWS}>
          {d.releases.map((r) => (
            <li key={r.tag} className={ROW}>
              <EntityLink to={release(r.tag)} className={LINK}>
                {r.tag}
              </EntityLink>
              <span className="type-small-13 text-tertiary">{date(r.at)}</span>
            </li>
          ))}
          {list.map((p) => (
            <li key={p.number} className={ROW}>
              <EntityLink to={pull(p.number)} className={LINK}>
                {`#${p.number} ${p.title}`}
              </EntityLink>
              {p.author && (
                <PersonLink
                  login={p.author}
                  className="shrink-0 type-small-13 text-tertiary no-underline hover:underline"
                >
                  {p.author}
                </PersonLink>
              )}
            </li>
          ))}
        </ul>
      )}
      {d.pulls && d.pulls.merged > list.length && (
        <p className="type-small-13 text-tertiary">{`The last ${list.length} of ${grouped(d.pulls.merged)} merged.`}</p>
      )}
    </Pane>
  );
}

/** One week of a repository: its commits and people, first commits, pull requests merged, releases and how its Vitals changed; a week at a time, back from the last whole one. */
export function DigestScreen({ route, go }: ScreenProps) {
  const asked = route.id;
  const digest = useSection<Digest>(DIGEST_PATH, asked === undefined ? {} : { from: asked });
  const d = digest.data;
  if (digest.error || digest.missing || !d)
    return (
      <div className="px-6 py-7 max-sm:px-4">
        <Notice kind={digest.error ? "failed" : digest.gathering ? "reading" : "partial"}>
          {digest.error ??
            "No digest yet. A week's digest is made on the Site from its stored pull requests."}
        </Notice>
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col">
      <Head d={d} go={go} />
      <PaneRow>
        <Work d={d} />
        <Newcomers d={d} />
        <VitalsChange d={d} />
      </PaneRow>
      <Shipped d={d} />
    </div>
  );
}

/** The digest screen while its week is read. */
export function DigestSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="border-b border-line-default px-6 pt-7 pb-5 max-sm:px-4">
        <span aria-hidden className="block h-6.5 w-80 max-w-full rounded-[3px] bg-data-track" />
      </div>
      {Array.from({ length: 8 }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}
