import type { ReviewPairs } from "@commitscape/data";
import { cx, NotReadYet, PaneHeader, ringInside, Pressable } from "../../ds";
import { grouped } from "../../format";
import { matrixOf, OTHERS, strength } from "./matrix";
import { inWindow, reviewTitle } from "./words";

/** The reviews of the Window: null where the Report has none to ask for. */
export type Reviewing = ReviewPairs | "failed" | "reading" | null;

export type Reviewers = {
  nameOf: (login: string) => string;
  isYou: (login: string) => boolean;
  href: (reviewer: string, author: string) => string | undefined;
};

function Waiting({ title, note }: { title: string; note: string }) {
  return (
    <>
      <PaneHeader title={title} note={note} />
      <NotReadYet shape="strata" />
    </>
  );
}

/** Who reviews whom: a row read it, the column wrote it, a stronger square has more. */
export function ReviewsPane({
  reviews,
  window,
  nameOf,
  isYou,
  href,
}: Reviewers & { reviews: Exclude<Reviewing, null>; window: string }) {
  if (reviews === "reading")
    return <Waiting title="Who reviews whom" note="Reading the reviews." />;
  if (reviews === "failed")
    return <Waiting title="Who reviews whom" note="The reviews could not be read just now." />;
  if (!reviews.read)
    return <Waiting title="Who reviews whom" note="Its pull requests are not read yet." />;
  const m = matrixOf(reviews);
  if (m.all === 0)
    return (
      <Waiting
        title="Who reviews whom"
        note={`Nobody has reviewed anybody’s pull request${window === "all" ? "" : ` ${inWindow(window)}`}.`}
      />
    );
  const name = (login: string) => (login === OTHERS ? "Others" : nameOf(login));
  const tone = (login: string, base: string) =>
    login !== OTHERS && isYou(login) ? "text-you" : base;
  return (
    <>
      <PaneHeader
        title={reviewTitle(reviews.pairs, nameOf)}
        note={`${grouped(m.all)} ${m.all === 1 ? "review" : "reviews"} ${inWindow(window)}. The row read it, the column wrote it. A stronger square has more.`}
      />
      <div className="overflow-x-auto">
        <table
          className="-m-0.75 w-[calc(100%+6px)] table-fixed border-separate border-spacing-0.75"
          style={{ minWidth: 148 + m.who.length * 48 }}
        >
          <thead>
            <tr className="h-6">
              <th className="w-23">
                <span className="sr-only">Reviewer</span>
              </th>
              {m.who.map((login) => (
                <th
                  key={login}
                  scope="col"
                  title={name(login)}
                  className={cx(
                    "truncate text-center type-label-12-medium",
                    tone(login, "text-secondary"),
                  )}
                >
                  {name(login)}
                </th>
              ))}
              <th scope="col" className="w-14 text-right type-label-12 text-tertiary">
                Reviews
              </th>
            </tr>
          </thead>
          <tbody>
            {m.who.map((reviewer, r) => (
              <tr key={reviewer} className="h-11">
                <th
                  scope="row"
                  className={cx(
                    "max-w-23 truncate text-left type-label-12-medium",
                    tone(reviewer, "text-primary"),
                  )}
                >
                  {name(reviewer)}
                </th>
                {m.who.map((author, a) => {
                  const v = m.cells[r]![a]!;
                  if (v === null)
                    return (
                      <td key={author} className="text-center type-label-12 text-tertiary">
                        –
                      </td>
                    );
                  const link =
                    v > 0 && reviewer !== OTHERS && author !== OTHERS
                      ? href(reviewer, author)
                      : undefined;
                  return (
                    <td
                      key={author}
                      className={cx(
                        "rounded-xs p-0 text-center type-label-12-medium text-primary",
                        strength(v, m.most),
                      )}
                    >
                      {link ? (
                        <Pressable
                          href={link}
                          aria-label={`${name(reviewer)} reviewed ${v} of ${name(author)}’s`}
                          className={cx(
                            "grid h-11 place-items-center rounded-xs no-underline",
                            ringInside,
                          )}
                        >
                          {v}
                        </Pressable>
                      ) : v > 0 ? (
                        v
                      ) : (
                        <span className="type-label-12 text-tertiary">–</span>
                      )}
                    </td>
                  );
                })}
                <td className="text-right type-label-12-medium text-primary">
                  {grouped(m.totals[r]!)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
