import { useState } from "react";
import { Grid01, Plus, XClose } from "@untitledui/icons";
import { PhoneField } from "../PhoneField";
import { SearchField } from "../SearchField";
import { cx, ringInside } from "../cx";
import { Pressable } from "../Pressable";
import { RepositoryTile } from "../RepositoryTile";
import type { SwitcherModel } from "./model";

/** The list the switcher opens: the other repositories, a field to find one, and the way to add one. */
export function SwitcherPanel({
  model,
  phone = false,
  onPick,
}: {
  model: SwitcherModel;
  phone?: boolean;
  onPick?: () => void;
}) {
  const [find, setFind] = useState("");
  const wanted = find.trim().toLowerCase();
  const shown = model.choices.filter((c) => `${c.owner}/${c.name}`.toLowerCase().includes(wanted));
  const Field = phone ? PhoneField : SearchField;
  return (
    <div className="flex min-h-0 flex-col gap-1.5">
      {model.choices.length > 6 && (
        <Field value={find} onChange={setFind} label="Find a repository" className="w-full" />
      )}
      <ul className="flex max-h-[min(50vh,28rem)] min-h-0 flex-col overflow-y-auto">
        {shown.map((choice) => (
          <li key={choice.id} className="group/choice relative flex items-center">
            <Pressable
              href={choice.href}
              onClick={onPick}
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
        ))}
        {shown.length === 0 && (
          <li className="px-2 py-3 type-small-13 text-secondary">
            No repository of yours matches.
          </li>
        )}
      </ul>
      {model.all && (
        <Pressable
          href={model.all.href}
          onClick={onPick}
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
