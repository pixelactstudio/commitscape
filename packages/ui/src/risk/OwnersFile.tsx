import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import {
  isGathering,
  type CodeOwners,
  type OwnersCompared,
  type Params,
} from "@commitscape/data";
import { dataQuery, GATHERING_POLL_MS, sectionOf, useLazyData, useSource } from "../data";
import { grouped, many } from "../format";
import {
  Badge,
  Button,
  Cell,
  Col,
  Meter,
  MoreLink,
  Presence,
  Rows,
  SecHead,
  SectionState,
  SkelRows,
  Th,
  Tr,
} from "../sheet";
import { AreaName, Who, type Open } from "./parts";

const SHOWN = 8;

function save(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "CODEOWNERS";
  a.click();
  URL.revokeObjectURL(url);
}

/** The repository's own CODEOWNERS file against its history in the Window: the share of files a rule covers, the owners it names who are no longer Active, the folders whose main committers it does not name, and the file the history suggests, to download. Asks again while the Site reads the file. */
export function OwnersFile({ asked, opens }: { asked: Params; opens: Open }) {
  const source = useSource();
  const span = { window: asked.window, from: asked.from, to: asked.to };
  const q = useQuery({
    ...dataQuery<OwnersCompared>(source, "/api/codeowners/compare", span),
    refetchInterval: (query) => (isGathering(query.state.data?.data) ? GATHERING_POLL_MS : false),
  });
  const suggested = useLazyData<CodeOwners>("/api/codeowners", span);
  const [all, setAll] = useState(false);
  const s = sectionOf<OwnersCompared>(q.data);
  const c = s.data;
  const text = suggested.data?.text ?? "";
  const download = (
    <Button size="sm" icon={Download} disabled={!text} onClick={() => save(text)}>
      Suggested CODEOWNERS
    </Button>
  );
  const owners = c ? (all ? c.owners : c.owners.slice(0, SHOWN)) : [];
  return (
    <Col>
      <SecHead
        title="CODEOWNERS"
        sub={
          c?.path
            ? `${c.path} at HEAD, set against the commits of the Window.`
            : "The repository's own CODEOWNERS file, set against the commits of the Window."
        }
        right={download}
      />
      {(q.isPending || s.gathering) && <SkelRows n={4} avatar={false} />}
      {s.missing && (
        <SectionState
          title="This Report has no CODEOWNERS check"
          text="It was written without the repository's CODEOWNERS file."
        />
      )}
      {s.error && <SectionState kind="error" title="The check did not load" text={s.error} />}
      {c && !c.path && (
        <SectionState
          title="No CODEOWNERS file"
          text="There is none in .github/, the root or docs/. Download the one the history suggests."
        />
      )}
      {c?.path && (
        <>
          <div className="flex flex-col gap-2">
            <p className="m-0 t-body text-ink">
              Its {many(c.rules, "rule names", "rules name")} an owner for{" "}
              <span className="font-semibold tabular-nums">{grouped(c.covered)}</span> of the{" "}
              {grouped(c.files)} files at HEAD ({Math.round(c.covered_share * 100)}%).
            </p>
            <Meter value={c.covered_share} label="Share of the files at HEAD a rule covers" />
          </div>
          <div className="flex flex-col gap-2">
            <p className="m-0 t-small text-ink-2">
              {many(c.named, "owner", "owners")} named: {grouped(c.not_active)} no longer Active,{" "}
              {grouped(c.unknown)} with no commit on the default branch,{" "}
              {many(c.teams, "team", "teams")}, which the commits cannot check.
            </p>
            <Th>
              <Cell grow>Owner</Cell>
              <Cell w={90}>Now</Cell>
              <Cell w={60} num>
                Files
              </Cell>
            </Th>
            <Rows label="Owners the file names">
              {owners.map((o) => (
                <Tr key={o.name}>
                  <Cell grow>
                    {o.person ? (
                      <Who p={o.person} onOpen={opens.person} />
                    ) : (
                      <span className="truncate t-mono text-ink">{o.name}</span>
                    )}
                  </Cell>
                  <Cell w={90}>
                    {o.team ? (
                      <Badge>team</Badge>
                    ) : o.person ? (
                      <Presence of={o.state} />
                    ) : (
                      <Badge tone="quiet">no commits</Badge>
                    )}
                  </Cell>
                  <Cell w={60} num>
                    {grouped(o.files)}
                  </Cell>
                </Tr>
              ))}
            </Rows>
            {c.owners.length > SHOWN && (
              <MoreLink onClick={() => setAll((a) => !a)}>
                {all ? `The first ${SHOWN}` : `All ${grouped(c.owners.length)}`}
              </MoreLink>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <p className="m-0 t-small text-ink-2">
              Of {many(c.folders_checked, "folder", "folders")} the history gives owners to, the
              file names none of their main committers for {grouped(c.disagree_total)}
              {c.folders_teams > 0
                ? `; ${many(c.folders_teams, "folder is", "folders are")} owned by a team and not checked`
                : ""}
              .
            </p>
            {c.disagree.length > 0 && (
              <Rows label="Folders the file does not match">
                {c.disagree.map((d) => (
                  <Tr key={d.folder}>
                    <Cell grow>
                      <AreaName folder={d.folder} onOpen={opens.folder} onFocus={opens.focus} />
                    </Cell>
                    <Cell w={160}>
                      <span className="truncate t-small text-ink-3">
                        {d.file_owners.length > 0 ? d.file_owners.join(" ") : "no one"}
                      </span>
                    </Cell>
                    <Cell w={200}>
                      <span className="flex min-w-0 flex-col gap-1">
                        {d.history.slice(0, 2).map((p) => (
                          <Who key={p.id} p={p} onOpen={opens.person} />
                        ))}
                      </span>
                    </Cell>
                  </Tr>
                ))}
              </Rows>
            )}
          </div>
        </>
      )}
    </Col>
  );
}
