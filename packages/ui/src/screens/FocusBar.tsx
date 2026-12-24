import type { ReactNode } from "react";
import { Target04, XClose } from "@untitledui/icons";
import type { Person } from "@commitscape/data";
import { useLazyData } from "../data";
import { useGitOptional } from "../git/source";
import { FOCUSED_SCREENS, focusOf, PERSON_SCREENS, TITLES, type Go, type Route } from "../route";
import { TERRAIN } from "../words";

function Chip({
  children,
  label,
  onClear,
}: {
  children: ReactNode;
  label: string;
  onClear: () => void;
}) {
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-md bg-surface-sunken ps-2 pe-1 type-label-12-medium text-primary">
      {children}
      <button
        type="button"
        aria-label={label}
        onClick={onClear}
        className="grid size-5 cursor-pointer place-items-center rounded border-0 bg-transparent p-0 text-tertiary hover:text-primary"
      >
        <XClose size={12} aria-hidden />
      </button>
    </span>
  );
}

/** The Focus the address narrows the screens to, a person and a folder, each with a way to clear it, and whether the screen on view honours each. */
export function FocusBar({ route, go }: { route: Route; go: Go }) {
  const { folder, person } = focusOf(route);
  const git = useGitOptional();
  const who = useLazyData<Person>(person === undefined ? null : "/api/person", {
    id: person,
    window: "all",
  });
  if (!folder && person === undefined) return null;
  const name = who.data?.person.name ?? `person ${person}`;
  const shared = !git && route.screen === "commits";
  const lines: string[] = [];
  if (person !== undefined && !git && route.screen === "activity")
    lines.push("A Shared Report keeps no Activity per person, so Activity shows everyone.");
  else if (person !== undefined && !PERSON_SCREENS.has(route.screen))
    lines.push(
      `${TITLES[route.screen]} shows everyone; Activity, Commits, Risk and ${TERRAIN} narrow to ${name}.`,
    );
  if (folder && shared)
    lines.push(
      `This Report keeps no file list per commit, so Commits shows the whole repository; Risk and ${TERRAIN} narrow to the folder.`,
    );
  else if (folder && !FOCUSED_SCREENS.has(route.screen))
    lines.push(
      `${TITLES[route.screen]} shows the whole repository; Commits, Risk and ${TERRAIN} narrow to ${folder}.`,
    );
  return (
    <div
      role="status"
      aria-label="Focus"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 type-label-12 text-secondary"
    >
      <Target04 size={14} aria-hidden className="text-tertiary" />
      <span>Focus</span>
      {person !== undefined && (
        <Chip label={`Clear the Focus on ${name}`} onClear={() => go({ person: undefined }, true)}>
          {name}
        </Chip>
      )}
      {folder && (
        <Chip
          label={`Clear the Focus on ${folder}`}
          onClear={() => go({ folder: undefined }, true)}
        >
          <span className="font-mono">{folder}</span>
        </Chip>
      )}
      {lines.map((l) => (
        <span key={l} className="text-tertiary">
          {l}
        </span>
      ))}
    </div>
  );
}
