import type { ReactNode } from "react";
import { FileCode2 } from "lucide-react";
import type { PersonRef } from "@commitscape/data";
import { useLogin } from "../components/login";
import { Avatar, Badge, cx } from "../sheet";
import { useIsYou } from "../story/context";

export type Open = {
  person: (id: number) => void;
  path?: (path: string) => void;
  folder: (path: string) => void;
};

/** A person in a row: their photo and name, opening them on the People screen; their share or meta after the name in grey. The viewer reads "You" in a dense row and carries a You badge in a large one. */
export function Who({
  p,
  onOpen,
  aux,
  size = 20,
  className,
}: {
  p: PersonRef;
  onOpen?: (id: number) => void;
  aux?: ReactNode;
  size?: 20 | 32;
  className?: string;
}) {
  const login = useLogin(p);
  const you = useIsYou()(p);
  const name = (
    <span className="truncate t-body-m text-ink">{you && size === 20 ? "You" : p.name}</span>
  );
  return (
    <span className={cx("flex min-w-0 items-center gap-2", className)}>
      <Avatar login={login} name={p.name} size={size} />
      {onOpen ? (
        <button
          type="button"
          onClick={() => onOpen(p.id)}
          className="plain-button min-w-0 truncate text-start hover:underline"
        >
          {name}
        </button>
      ) : (
        name
      )}
      {you && size === 32 && <Badge tone="brand">You</Badge>}
      {aux !== undefined && <span className="shrink-0 t-small text-ink-3 tabular-nums">{aux}</span>}
    </span>
  );
}

/** A file's name and the folder it sits in, opening it in Code when it can; with its icon where the file leads the row. */
export function FileName({
  path,
  onOpen,
  icon = false,
}: {
  path: string;
  onOpen?: (path: string) => void;
  icon?: boolean;
}) {
  const parts = path.split("/");
  const name = parts.at(-1) ?? path;
  const folder = parts.at(-2);
  const text = <span className="truncate t-body-m text-ink">{name}</span>;
  return (
    <span
      className={cx("flex min-w-0 gap-1.5", icon ? "items-center" : "items-baseline")}
      title={path}
    >
      {icon && (
        <FileCode2
          size={16}
          aria-hidden
          strokeWidth={1.75}
          className="me-0.5 shrink-0 text-ink-3"
        />
      )}
      {onOpen ? (
        <button
          type="button"
          onClick={() => onOpen(path)}
          className="plain-button min-w-0 truncate text-start hover:underline"
        >
          {text}
        </button>
      ) : (
        text
      )}
      {folder && <span className="shrink-0 truncate t-small text-ink-3">{folder}</span>}
    </span>
  );
}

/** An Area: its parent in grey, then its name; the top of the repository in words. */
export function AreaName({ folder, onOpen }: { folder: string; onOpen?: (path: string) => void }) {
  const parts = folder.replace(/\/$/, "").split("/");
  const inner = (
    <span className="min-w-0 truncate t-body" title={folder || "The whole repository"}>
      {folder === "" ? (
        <span className="font-medium text-ink">The whole repository</span>
      ) : (
        <>
          {parts.length > 1 && <span className="text-ink-3">{parts.at(-2)} / </span>}
          <span className="font-medium text-ink">{parts.at(-1)}</span>
        </>
      )}
    </span>
  );
  return onOpen ? (
    <button
      type="button"
      onClick={() => onOpen(folder === "" ? "/" : folder)}
      className="plain-button flex min-w-0 text-start hover:underline"
    >
      {inner}
    </button>
  ) : (
    inner
  );
}
