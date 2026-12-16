import { ArrowLeftRight, Folder } from "lucide-react";
import type { Risk } from "@commitscape/data";
import { many } from "../format";
import * as to from "../to";
import { EntityLink } from "../kit/link";
import { Badge, Col, Meter, SecHead, SectionState } from "../sheet";
import { pct } from "./model";

const SHOWN = 7;

const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1) || "/";

function FolderLink({ path }: { path: string }) {
  return (
    <EntityLink
      to={to.folder(path)}
      title={path || "/"}
      className="min-w-0 truncate t-body-m text-ink no-underline hover:underline"
    >
      {nameOf(path)}
    </EntityLink>
  );
}

/** Change Coupling between components: the folders two levels deep that change together, with the support and degrees file coupling uses. */
export function FolderCoupling({ risk }: { risk: Risk }) {
  const rows = (risk.folder_coupling ?? []).slice(0, SHOWN);
  const total = risk.lists.folder_coupling?.total ?? risk.folder_coupling?.length ?? 0;
  return (
    <Col className="lg:flex-[640_1_0%]">
      <SecHead
        title="Folders that change together"
        sub={`Components two folders deep, each changed in ${risk.basis.coupling.support} or more commits: how often a commit changed both, of those that changed either.`}
        right={total > 0 ? <Badge>{many(total, "pair", "pairs")}</Badge> : undefined}
      />
      {rows.length === 0 ? (
        <SectionState
          kind="clear"
          title="No folders change together"
          text="No two components changed together often enough in this Window."
        />
      ) : (
        <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
          {rows.map((r) => (
            <div
              key={`${r.first}\n${r.second}`}
              className="flex items-center justify-between gap-3 py-2.5"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Folder size={14} aria-hidden className="shrink-0 text-ink-3" />
                  <FolderLink path={r.first} />
                  <ArrowLeftRight size={12} aria-label="and" className="shrink-0 text-ink-3" />
                  <FolderLink path={r.second} />
                </span>
                <span className="truncate t-small text-ink-3">
                  {many(r.together, "commit", "commits")} together
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <Meter value={r.degree} max={1} tone="violet" width={48} />
                <span className="w-9 text-end t-body-m text-ink tabular-nums">{pct(r.degree)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </Col>
  );
}
