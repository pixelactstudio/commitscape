import { useRef, useState, type KeyboardEvent } from "react";
import { Building07, Grid01, Plus, XClose } from "@untitledui/icons";
import { PhoneField } from "../PhoneField";
import { SearchField } from "../SearchField";
import { cx, ringInside } from "../cx";
import { Pressable } from "../Pressable";
import { RepositoryTile } from "../RepositoryTile";
import type { SwitcherChoice, SwitcherModel, SwitcherOrganisation } from "./model";

const VISITED_SHOWN = 6;

const stops = (panel: HTMLElement | null) =>
  panel ? [...panel.querySelectorAll<HTMLElement>("[data-switch]")] : [];

export type SwitcherPanelProps = {
  model: SwitcherModel;
  phone?: boolean;
  onPick?: () => void;
};

/** The list the switcher opens: a field to find a repository, the pinned ones and the last visited, the person's organisations, and the way to add one. The arrow keys move through it and Enter opens the first match. */
export function SwitcherPanel({ model, phone = false, onPick }: SwitcherPanelProps) {
  const [find, setFind] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const wanted = find.trim().toLowerCase();
  const fits = (words: string) => words.toLowerCase().includes(wanted);
  const matching = model.choices.filter((c) => fits(`${c.owner}/${c.name}`));
  const pinned = matching.filter((c) => c.pinned);
  const visited = matching
    .filter((c) => !c.pinned)
    .slice(0, wanted === "" ? VISITED_SHOWN : undefined);
  const organisations = (model.organisations ?? []).filter((o) => fits(o.name));
  const nothing = pinned.length + visited.length + organisations.length === 0;
  const Field = phone ? PhoneField : SearchField;
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const all = stops(panel.current);
    const next =
      all[
        all.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1)
      ];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  const open = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    panel.current?.querySelector<HTMLElement>("ul a[data-switch]")?.click();
  };
  const section = (label: string, rows: readonly SwitcherChoice[]) =>
    rows.length > 0 && (
      <li key={label} className="flex flex-col">
        <span className="flex h-7 items-end px-2 type-small-13 text-tertiary">{label}</span>
        <ul className="flex flex-col">
          {rows.map((choice) => (
            <ChoiceRow
              key={choice.id}
              choice={choice}
              model={model}
              phone={phone}
              onPick={onPick}
            />
          ))}
        </ul>
      </li>
    );
  return (
    <div ref={panel} onKeyDown={move} className="flex min-h-0 flex-col gap-1.5">
      <Field
        value={find}
        onChange={setFind}
        onKeyDown={open}
        label="Find a repository"
        className="w-full"
        data-switch=""
        autoFocus={!phone}
      />
      <ul className="flex max-h-[min(66vh,34rem)] min-h-0 flex-col overflow-y-auto">
        {section("Pinned", pinned)}
        {section("Last visited", visited)}
        {organisations.length > 0 && (
          <li className="flex flex-col">
            <span className="flex h-7 items-end px-2 type-small-13 text-tertiary">
              Organisations
            </span>
            <ul className="flex flex-col">
              {organisations.map((o) => (
                <Organisation key={o.id} organisation={o} phone={phone} onPick={onPick} />
              ))}
            </ul>
          </li>
        )}
        {nothing && (
          <li className="px-2 py-3 type-small-13 text-secondary">
            {wanted === "" ? "No repository yet." : "Nothing of yours matches."}
          </li>
        )}
      </ul>
      {model.all && (
        <Pressable
          href={model.all.href}
          onClick={onPick}
          data-switch=""
          className={cx(
            "flex items-center gap-2 rounded-md border-t border-line-subtle px-2 type-body-14 text-primary no-underline hov:bg-surface-hover",
            phone ? "h-13" : "h-9",
            ringInside,
          )}
        >
          <Grid01 size={16} aria-hidden className="text-tertiary" />
          {model.all.label}
        </Pressable>
      )}
      {model.add && (
        <Pressable
          href={model.add.href}
          onClick={onPick}
          data-switch=""
          className={cx(
            "flex items-center gap-2 rounded-md border-t border-line-subtle px-2 type-body-14 text-primary no-underline hov:bg-surface-hover",
            phone ? "h-12" : "h-9",
            ringInside,
          )}
        >
          <Plus size={16} aria-hidden className="text-tertiary" />
          {model.add.label}
        </Pressable>
      )}
    </div>
  );
}

function ChoiceRow({
  choice,
  model,
  phone,
  onPick,
}: {
  choice: SwitcherChoice;
  model: SwitcherModel;
  phone: boolean;
  onPick?: (() => void) | undefined;
}) {
  return (
    <li className="group/choice relative flex items-center">
      <Pressable
        href={choice.href}
        onClick={onPick}
        data-switch=""
        aria-current={choice.current ? "page" : undefined}
        title={`${choice.owner}/${choice.name}`}
        className={cx(
          "flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 no-underline",
          phone ? "h-16" : "h-12",
          choice.current ? "bg-surface-selected" : "hov:bg-surface-hover",
          ringInside,
        )}
      >
        <RepositoryTile
          weeks={choice.weeks === undefined ? [] : choice.weeks}
          size={phone ? 36 : 28}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate type-small-13 text-tertiary">{choice.owner}</span>
          <span className="truncate type-body-14-medium text-primary">{choice.name}</span>
        </span>
        {!!choice.waiting && (
          <span className="shrink-0 type-small-13 text-secondary">{choice.waiting} wait</span>
        )}
      </Pressable>
      {model.onUnpin && choice.pinned && (
        <button
          type="button"
          onClick={() => model.onUnpin?.(choice)}
          aria-label={`Unpin ${choice.owner}/${choice.name}`}
          title="Unpin"
          className={cx(
            "grid shrink-0 cursor-pointer place-items-center rounded-md text-tertiary hov:text-primary",
            phone
              ? "size-11"
              : "size-7 opacity-0 group-focus-within/choice:opacity-100 group-hover/choice:opacity-100",
            ringInside,
          )}
        >
          <XClose size={14} aria-hidden />
        </button>
      )}
    </li>
  );
}

function Organisation({
  organisation,
  phone,
  onPick,
}: {
  organisation: SwitcherOrganisation;
  phone: boolean;
  onPick?: (() => void) | undefined;
}) {
  return (
    <li className="flex items-center">
      <Pressable
        href={organisation.href}
        onClick={onPick}
        data-switch=""
        aria-current={organisation.current ? "page" : undefined}
        className={cx(
          "flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 no-underline",
          phone ? "h-14" : "h-10",
          organisation.current ? "bg-surface-selected" : "hov:bg-surface-hover",
          ringInside,
        )}
      >
        <span
          className={cx(
            "grid shrink-0 place-items-center rounded-md bg-data-amount-2 text-primary",
            phone ? "size-9" : "size-7",
          )}
        >
          <Building07 size={16} aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate type-body-14-medium text-primary">
          {organisation.name}
        </span>
      </Pressable>
    </li>
  );
}
