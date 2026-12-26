import { useState } from "react";
import { ChevronSelectorVertical } from "@untitledui/icons";
import { later } from "@commitscape/ui";
import { Avatar, cx, Popped, ringInside, WaitMark } from "@commitscape/ui/ds";
import type { PersonSearchProps } from "#/components/PersonSearch";
import type { SubjectOption, SubjectSearchProps } from "#/components/studio/SubjectSearch";

const PersonSearch = later<PersonSearchProps>(() =>
  import("#/components/PersonSearch").then((m) => m.PersonSearch),
);
const SubjectSearch = later<SubjectSearchProps>(() =>
  import("#/components/studio/SubjectSearch").then((m) => m.SubjectSearch),
);

export type SubjectKind = "repository" | "organisation" | "person";

export type { SubjectOption };

const NOUN: Record<SubjectKind, string> = {
  repository: "repository",
  organisation: "organisation",
  person: "person",
};

const TITLES: Record<SubjectKind, string> = {
  repository: "Which repository",
  organisation: "Which organisation",
  person: "Whose Versus",
};

/** Which repository, organisation or person a group of Cards is about: its name as a field, and a list that opens under it with the ones that are yours first, then a search of GitHub. */
export function SubjectPicker({
  kind,
  name,
  given,
  options,
  onPick,
  waiting = false,
}: {
  kind: SubjectKind;
  name: string | null;
  /** Whether the address chose it; otherwise it is the one the person works in most. */
  given: boolean;
  options: readonly SubjectOption[];
  onPick: (value: string) => void;
  waiting?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pick = (value: string) => {
    setOpen(false);
    onPick(value);
  };
  return (
    <div className="flex flex-col gap-1">
      <Popped
        open={open}
        onOpenChange={setOpen}
        align="start"
        title={TITLES[kind]}
        className="z-50 flex w-80 max-w-[calc(100vw-24px)] flex-col gap-2 rounded-lg border border-line-strong bg-surface-raised p-2 shadow-pop outline-none data-closed:hidden"
        needs={kind === "person" ? PersonSearch.load : SubjectSearch.load}
        face={
          <button
            type="button"
            className={cx(
              "flex h-9 w-full cursor-pointer items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2.5 text-left hov:border-tertiary max-sm:h-11",
              ringInside,
            )}
          >
            {kind !== "repository" && name && <Avatar login={name} name={name} size={18} />}
            <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
              {name ?? `Choose a ${NOUN[kind]}`}
            </span>
            <WaitMark waiting={waiting} label="Reading" size={14} />
            <ChevronSelectorVertical size={16} aria-hidden className="shrink-0 text-tertiary" />
          </button>
        }
      >
        {() =>
          kind === "person" ? (
            <PersonSearch
              autoFocus
              suggestions={options.map((o) =>
                o.hint ? { login: o.value, note: o.hint } : { login: o.value },
              )}
              onPick={pick}
            />
          ) : (
            <SubjectSearch kind={kind} options={options} onPick={pick} />
          )
        }
      </Popped>
      {name && !given && (
        <p className="type-small-13 text-tertiary">
          {kind === "person"
            ? "Somebody you work with often"
            : `The ${NOUN[kind]} you work in most`}
        </p>
      )}
    </div>
  );
}
