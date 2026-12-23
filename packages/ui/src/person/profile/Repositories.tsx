import type { PersonDays } from "@commitscape/data";
import { Lock01 } from "@untitledui/icons";
import { cx, RepositoryTile, rowRing, Stretch } from "../../ds";
import { num } from "../../drawings/format";
import { SmallHill } from "../../drawings/SmallHill";
import { smallScale } from "../../drawings/smallHillLayout";
import { Failed, Head, More, Waiting } from "../parts";
import { ready, times, type Loaded } from "../words";
import {
  firstRepositories,
  placeWords,
  repositoriesFinding,
  weeksOfDays,
  type Repository,
} from "./model";

const ROWS = 6;
const ROWS_ON_A_PHONE = 4;

export type RepositoriesProps = {
  days: Loaded<PersonDays>;
  self: boolean;
  first: string;
  login: string;
  built: (owner: string, name: string) => boolean;
  onRetry?: () => void;
  wide?: boolean;
  id?: string;
};

function Row({
  repo,
  self,
  first,
  login,
  built,
  max,
  phone,
  wide,
}: {
  repo: Repository;
  self: boolean;
  first: string;
  login: string;
  built: boolean;
  max: number;
  phone: boolean;
  wide: boolean;
}) {
  const place = placeWords(repo.place, self, first);
  const href = built ? `/u/${login}/${repo.owner}/${repo.name}` : `/gh/${repo.owner}/${repo.name}`;
  return (
    <li
      className={cx(
        "relative flex h-13 items-center gap-4 border-t border-line-subtle max-sm:h-14.5 max-sm:gap-3 max-sm:border-t-0",
        phone && "max-sm:hidden",
        rowRing,
      )}
    >
      <div
        className={cx(
          "flex min-w-0 shrink-0 items-center gap-3",
          wide ? "w-55" : "w-45",
          "max-lg:w-40 max-sm:w-auto max-sm:flex-1",
        )}
      >
        <RepositoryTile weeks={weeksOfDays(repo.days)} />
        <div className="flex min-w-0 flex-col">
          <Stretch
            href={href}
            aria-label={`${repo.owner} / ${repo.name}`}
            className="truncate type-body-14-medium text-primary max-sm:type-body-16"
          >
            {repo.name}
          </Stretch>
          <span className="truncate type-small-13 text-tertiary max-sm:hidden">{repo.owner}</span>
        </div>
      </div>
      <div
        aria-hidden
        className={cx("shrink-0", wide ? "w-95" : "w-60", "max-lg:w-40 max-sm:w-20")}
      >
        <SmallHill
          days={repo.days}
          you={self}
          max={max}
          height={38}
          width={wide ? 380 : 240}
          label={`${repo.name}: what was done each day`}
          empty="Nothing in 12 months"
        />
      </div>
      <span className="w-16 shrink-0 text-right type-body-14 text-primary tabular-nums max-sm:w-12 max-sm:type-body-16">
        {num(repo.total)}
      </span>
      <span className="min-w-0 flex-1 truncate type-body-14 text-secondary max-sm:hidden">
        {place}
      </span>
      {repo.private && (
        <span className="flex shrink-0 items-center gap-1.5 type-small-13 text-tertiary">
          <Lock01 size={14} aria-hidden />
          <span className="max-sm:sr-only">Private</span>
        </span>
      )}
    </li>
  );
}

/** Where a year went, a row a repository with its days on one scale and the place among everyone there. */
export function Repositories({
  days,
  self,
  first,
  login,
  built,
  onRetry,
  wide = true,
  id,
}: RepositoriesProps) {
  if (!ready(days))
    return (
      <div className="flex flex-col gap-3">
        <Head title="Where the year went" />
        {days === "loading" ? (
          <Waiting height={ROWS * 52} label="Reading the repositories" />
        ) : (
          <Failed
            words="The repositories could not be read."
            onRetry={onRetry}
            height={ROWS * 52}
          />
        )}
      </div>
    );
  const { rows, more, moreTotal, all } = firstRepositories(days, ROWS);
  const max = smallScale(rows.map((r) => r.days));
  const note =
    days.repositories.length === 0
      ? "Nothing was done in a repository in the last 12 months."
      : self
        ? "What you did in 12 months, day by day on one scale. Your place is among everybody who worked there."
        : `12 months, day by day on one scale.${more > 0 ? ` ${times(more, "more repository", "more repositories")} had ${times(moreTotal, "contribution")}.` : ""}`;
  return (
    <div id={id} className="flex flex-col gap-3">
      <Head
        title={repositoriesFinding(days)}
        note={
          <>
            <span className="max-sm:hidden">{note}</span>
            {days.source === "stored" && " Only repositories read here are in it."}
          </>
        }
        aside={
          self && all > 0 ? (
            <More href="/repositories" className="max-sm:hidden">
              {`All ${times(all, "repository", "repositories")}`}
            </More>
          ) : undefined
        }
      />
      {rows.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {rows.map((repo, i) => (
            <Row
              key={`${repo.owner}/${repo.name}`}
              repo={repo}
              self={self}
              first={first}
              login={login}
              built={built(repo.owner, repo.name)}
              max={max}
              wide={wide}
              phone={i >= ROWS_ON_A_PHONE}
            />
          ))}
          {self && more > 0 && (
            <li className="flex h-12 items-center gap-4 border-t border-line-subtle max-sm:hidden">
              <span className={cx("shrink-0 type-body-14 text-secondary", "w-55 xl:w-154")}>
                {`${times(more, "more repository", "more repositories")}`}
              </span>
              <span className="w-16 text-right type-body-14 text-primary tabular-nums">
                {num(moreTotal)}
              </span>
            </li>
          )}
        </ul>
      )}
      {self && all > 0 && (
        <More href="/repositories" className="sm:hidden">
          {`All ${times(all, "repository", "repositories")}`}
        </More>
      )}
    </div>
  );
}
