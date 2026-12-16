import type { Risk } from "@commitscape/data";
import { many } from "../format";
import * as to from "../to";
import { AreaCell, Badge, Cell, Col, Rows, Section, SecHead, SectionState, Tr } from "../sheet";
import { pct } from "./model";

const SHOWN = 8;

/** Change Coupling between components: the folders two levels deep that change together, with the support and degrees file coupling uses. */
export function FolderCoupling({ risk }: { risk: Risk }) {
  const rows = (risk.folder_coupling ?? []).slice(0, SHOWN);
  const total = risk.lists.folder_coupling?.total ?? risk.folder_coupling?.length ?? 0;
  return (
    <Section label="Folders that change together">
      <Col className="flex-1">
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
          <Rows label="Folders that change together">
            {rows.map((r) => (
              <Tr key={`${r.first}\n${r.second}`} small>
                <Cell grow className="gap-2">
                  <AreaCell path={r.first || "/"} to={to.folder(r.first)} />
                  <span className="t-small text-ink-3">and</span>
                  <AreaCell path={r.second || "/"} to={to.folder(r.second)} />
                </Cell>
                <Cell w={96} num className="t-small text-ink-3">
                  {many(r.together, "commit", "commits")}
                </Cell>
                <Cell w={56} num className="t-body text-ink">
                  {pct(r.degree)}
                </Cell>
              </Tr>
            ))}
          </Rows>
        )}
      </Col>
    </Section>
  );
}
