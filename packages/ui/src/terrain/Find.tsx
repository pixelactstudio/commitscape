import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { File06, Folder, SearchMd, XClose } from "@untitledui/icons";
import { cx } from "../ds/cx";
import type { Found } from "./engine";
import type { TerrainSource } from "./source";
import { splitPath } from "./words";

/** Finds a file or a folder by part of its path and travels to it. */
export function Find({
  source,
  onFound,
  className,
}: {
  source: TerrainSource;
  onFound: (found: Found) => void;
  className?: string;
}) {
  const id = useId();
  const [words, setWords] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    const q = words.trim();
    if (!q) {
      setFound([]);
      return;
    }
    const wait = setTimeout(() => {
      void source.ask("find", { words: q }).then((f) => {
        if (!live) return;
        setFound(f);
        setAt(0);
      });
    }, 80);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [words, source]);

  const pick = (f: Found | undefined) => {
    if (!f) return;
    onFound(f);
    setOpen(false);
    setWords("");
    input.current?.blur();
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setAt((a) => (found.length ? (a + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(found[at]);
    } else if (e.key === "Escape" && (open || words)) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setWords("");
    }
  };
  const shown = open && words.trim() !== "";
  return (
    <div className={cx("relative w-[200px]", className)}>
      <span className="flex h-8 items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2 has-[input:focus-visible]:border-primary has-[input:focus-visible]:shadow-[0_0_0_1px_var(--text-primary)] hov:border-tertiary">
        <SearchMd size={16} className="shrink-0 text-tertiary" aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-activedescendant={shown && found[at] ? `${id}-${at}` : undefined}
          aria-label="Find a file or folder"
          placeholder="Find a file or folder"
          value={words}
          onChange={(e) => {
            setWords(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={key}
          className="min-w-0 flex-1 bg-transparent type-body-14 text-primary outline-none placeholder:text-tertiary"
        />
        {words !== "" && (
          <button
            type="button"
            aria-label="Clear"
            onClick={() => setWords("")}
            className="cursor-pointer rounded-sm text-tertiary outline-none hov:text-primary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <XClose size={14} aria-hidden />
          </button>
        )}
      </span>
      {shown && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Files and folders"
          className="absolute top-9 right-0 z-30 w-[320px] overflow-hidden rounded-md border border-line-default bg-surface-raised py-1 shadow-[0_8px_24px_#0000001f]"
        >
          {found.length === 0 ? (
            <li className="px-3 py-2 type-body-14 text-tertiary">Nothing here is called that</li>
          ) : (
            found.map((f, i) => {
              const [folder, name] = splitPath(f.path);
              const Icon = f.kind === "folder" ? Folder : File06;
              return (
                <li
                  key={`${f.kind}${f.path}`}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === at}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(f);
                  }}
                  onMouseEnter={() => setAt(i)}
                  className={cx(
                    "flex h-9 cursor-pointer items-center gap-2 px-3",
                    i === at && "bg-surface-hover",
                  )}
                >
                  <Icon size={16} className="shrink-0 text-tertiary" aria-hidden />
                  <span className="min-w-0 truncate type-body-14">
                    <span className="text-tertiary">{folder}</span>
                    <span className="text-primary">{name}</span>
                  </span>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
