import { useState } from "react";
import type { Island, Params, Risk } from "@commitscape/data";
import { useLazyData } from "../data";
import { compact, grouped } from "../format";
import { Cell, Col, MoreLink, Rows, SecHead, SectionState, Th, Tr } from "../sheet";
import { pct } from "./model";
import { AreaName, Who, type Open } from "./parts";
import { useIsYou } from "../story/context";

const SHOWN = 5;

/** The Knowledge Islands: Areas one Active person made more than 80% of the commits of, with the person who comes next as the natural hand-over. */
export function Islands({
  risk,
  asked,
  opens,
  solo,
}: {
  risk: Risk;
  asked: Params;
  opens: Open;
  solo: boolean;
}) {
  const [all, setAll] = useState(false);
  const isYou = useIsYou();
  const total = risk.lists.islands?.total ?? risk.islands.length;
  const more = useLazyData<Risk>(all && total > risk.islands.length ? "/api/risk" : null, {
    ...asked,
    list: "islands",
    top: Math.min(total, 200),
  });
  const list = all && more.data ? more.data.islands : risk.islands;
  const rows = all ? list : list.slice(0, SHOWN);
  const known = rows.some((i) => (i as Partial<Island>).next !== undefined);
  return (
    <Col className="lg:flex-[580_1_0%]">
      <SecHead
        title="Knowledge Islands"
        sub="Areas where one Active person made more than 80% of the commits."
        right={
          total > SHOWN ? (
            <MoreLink onClick={() => setAll((a) => !a)}>
              {all ? `The first ${SHOWN}` : `All ${grouped(total)}`}
            </MoreLink>
          ) : undefined
        }
      />
      {solo ? (
        <p className="m-0 t-body text-ink-2 text-pretty">
          With one person, all the code is theirs: there is no island to tell apart from the rest.
        </p>
      ) : rows.length === 0 ? (
        <SectionState
          kind="clear"
          title="No Knowledge Island"
          text={`No Area of ${risk.basis.owners.island_commits} or more commits is held by one Active person.`}
        />
      ) : (
        <div className="w-full overflow-x-auto">
          <div className="flex min-w-[520px] flex-col">
            <Th>
              <Cell grow>Area</Cell>
              <Cell w={150}>Holder</Cell>
              <Cell w={36} num>
                Lines
              </Cell>
              <Cell w={48} num>
                Commits
              </Cell>
              {known && <Cell w={120}>Next closest</Cell>}
            </Th>
            <Rows label="Knowledge Islands">
              {rows.map((i) => (
                <Tr key={i.folder} you={isYou(i.owner.person)}>
                  <Cell grow>
                    <AreaName folder={i.folder} onOpen={opens.folder} onFocus={opens.focus} />
                  </Cell>
                  <Cell w={150}>
                    <Who p={i.owner.person} onOpen={opens.person} aux={pct(i.owner.share)} />
                  </Cell>
                  <Cell w={36} num className="t-body text-ink">
                    {compact(i.lines)}
                  </Cell>
                  <Cell w={48} num className="t-body text-ink">
                    {grouped(i.commits)}
                  </Cell>
                  {known && (
                    <Cell w={120} className="gap-1.5">
                      {i.next ? (
                        <>
                          <button
                            type="button"
                            onClick={() => i.next && opens.person(i.next.person.id)}
                            className="plain-button min-w-0 truncate t-body text-ink-2 hover:underline"
                          >
                            {i.next.person.name}
                          </button>
                          <span className="shrink-0 t-small text-ink-3 tabular-nums">
                            {pct(i.next.share)}
                          </span>
                        </>
                      ) : (
                        <span className="t-small text-ink-3">Nobody else</span>
                      )}
                    </Cell>
                  )}
                </Tr>
              ))}
            </Rows>
          </div>
        </div>
      )}
    </Col>
  );
}
