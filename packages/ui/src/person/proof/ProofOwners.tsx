import { useState } from "react";
import { ChevronRight, Lock01 } from "@untitledui/icons";
import { Checkbox, cx, SearchField } from "../../ds";
import { num } from "../../drawings/format";
import { FIND_FROM, groupByOwner, OPEN_FROM, type OwnerGroup, type RepositoryRow } from "./owners";

export type ProofOwnersProps = {
  repositories: readonly RepositoryRow[];
  onRepositories: (repos: string[], on: boolean) => void;
};

function Count({ value }: { value: number }) {
  return <span className="ml-auto shrink-0 type-small-13 text-tertiary tabular-nums">{num(value)}</span>;
}

function Repository({
  row,
  label,
  onChange,
}: {
  row: RepositoryRow;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <li title={row.repo} className="flex min-h-10 items-center gap-2 max-sm:min-h-12">
      <Checkbox
        label={label}
        checked={row.on}
        onChange={onChange}
        className="min-w-0 flex-1 max-sm:[&_label]:type-body-16 [&_label]:min-w-0 [&_label]:truncate"
      />
      {row.private && <Lock01 size={14} aria-label="Private" className="shrink-0 text-tertiary" />}
      <Count value={row.count} />
    </li>
  );
}

function Owner({
  group,
  open,
  onToggle,
  onRepositories,
}: {
  group: OwnerGroup;
  open: boolean;
  onToggle: () => void;
  onRepositories: (repos: string[], on: boolean) => void;
}) {
  const all = group.repositories.map((r) => r.repo);
  const mixed = group.on > 0 && group.on < all.length;
  return (
    <li className="flex flex-col">
      <div className="flex min-h-10 items-center gap-2 max-sm:min-h-12">
        <Checkbox
          label={`All of ${group.owner}`}
          hideLabel
          checked={group.on === all.length}
          mixed={mixed}
          onChange={(on) => onRepositories(all, mixed ? true : on)}
        />
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-sm text-left outline-offset-2 max-sm:min-h-12"
        >
          <ChevronRight
            size={16}
            aria-hidden
            className={cx("shrink-0 text-tertiary", open && "rotate-90")}
          />
          <span className="flex min-w-0 flex-1 flex-col py-1">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate type-body-14-medium text-primary max-sm:type-body-16-medium">
                {group.owner}
              </span>
              <span className="shrink-0 type-small-13 text-tertiary tabular-nums">
                {num(group.count)}
              </span>
            </span>
            {(group.private || group.repositories.length > 1) && (
              <span className="flex items-center gap-1 type-small-13 text-tertiary">
                {group.private && (
                  <Lock01 size={12} aria-label="Private" className="shrink-0" />
                )}
                <span className="truncate">
                  {group.repositories.length > 1
                    ? `${num(group.repositories.length)} repositories`
                    : "Private"}
                </span>
              </span>
            )}
          </span>
        </button>
      </div>
      {open && (
        <ul className="m-0 flex max-h-64 list-none flex-col overflow-y-auto p-0 pl-6">
          {group.repositories.map((r) => (
            <Repository
              key={r.repo}
              row={r}
              label={r.name}
              onChange={(on) => onRepositories([r.repo], on)}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** The repositories on a Proof of Work, one row for each owner with a box for all of it, closed when it holds more than a few and opening to its repositories; a find field above it when there are many. */
export function ProofOwners({ repositories, onRepositories }: ProofOwnersProps) {
  const [find, setFind] = useState("");
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const wanted = find.trim().toLowerCase();
  const groups = groupByOwner(repositories).flatMap((g): OwnerGroup[] => {
    if (!wanted) return [g];
    const held = g.repositories.filter((r) => r.repo.toLowerCase().includes(wanted));
    return held.length > 0 ? [{ ...g, repositories: held }] : [];
  });
  const many = repositories.length > FIND_FROM;
  return (
    <div className="flex flex-col gap-2">
      {many && (
        <SearchField
          label="Find a repository"
          value={find}
          onChange={setFind}
          className="w-full max-sm:h-11"
        />
      )}
      {groups.length === 0 ? (
        <p className="type-body-14 text-secondary">No repository on it is called that.</p>
      ) : (
        <ul className="m-0 -mx-1 flex max-h-112 list-none flex-col overflow-y-auto p-0 px-1">
          {groups.map((g) =>
            g.repositories.length === 1 && !wanted ? (
              <Repository
                key={g.owner}
                row={g.repositories[0]!}
                label={g.repositories[0]!.repo}
                onChange={(on) => onRepositories([g.repositories[0]!.repo], on)}
              />
            ) : (
              <Owner
                key={g.owner}
                group={g}
                open={
                  wanted !== "" || (toggled.get(g.owner) ?? g.repositories.length <= OPEN_FROM)
                }
                onToggle={() =>
                  setToggled(
                    new Map(toggled).set(
                      g.owner,
                      !(toggled.get(g.owner) ?? g.repositories.length <= OPEN_FROM),
                    ),
                  )
                }
                onRepositories={onRepositories}
              />
            ),
          )}
        </ul>
      )}
    </div>
  );
}
