import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { useQuery } from "@tanstack/react-query";
import { isGathering, type OwnersCompared, type Params } from "@commitscape/data";
import { LinesSkeleton } from "../components/Loading";
import { Name } from "../components/Name";
import { PresenceBadge } from "../components/Presence";
import { dataQuery, GATHERING_POLL_MS, sectionOf, useSource } from "../data";
import { grouped, many } from "../format";
import { Meter, Panel } from "../kit/layout";
import { Pill } from "../kit/primitives";
import type { Open } from "./table";

const SHOWN = 12;

const WINDOW_WORDS: Record<string, string> = { "30d": "the last 30 days", "90d": "the last 90 days", "1y": "the last year", all: "the whole history" };

/** The repository's own CODEOWNERS file against its history in the Window: how much of the code a rule covers, the owners it names with whether they are still Active, and the folders whose most frequent committers it does not name. Polls while the Site reads the file. */
export function OwnersFileCheck({ asked, span, opens }: { asked: Params; span: string; opens: Open }) {
  const source = useSource();
  const q = useQuery({
    ...dataQuery<OwnersCompared>(source, "/api/codeowners/compare", { window: asked.window, from: asked.from, to: asked.to }),
    refetchInterval: (query) => (isGathering(query.state.data?.data) ? GATHERING_POLL_MS : false),
  });
  const [all, setAll] = useState(false);
  const s = sectionOf<OwnersCompared>(q.data);
  const c = s.data;
  return (
    <Panel title="Your CODEOWNERS against the history" description={c?.path ? `${c.path} at HEAD, set against the commits ${span}` : `The repository's own CODEOWNERS file, set against the commits ${span}`}>
      {(q.isPending || s.gathering) && (
        <>
          {s.gathering && <p className="m-0 type-description">Reading the CODEOWNERS file at HEAD…</p>}
          <LinesSkeleton lines={4} />
        </>
      )}
      {s.missing && <p className="m-0 type-description">This Report was written without the repository’s CODEOWNERS file. Share it again with a newer commitscape to add it.</p>}
      {s.error && <p className="m-0 type-description">{s.error}</p>}
      {c && !c.path && <p className="m-0 type-description">The repository has no CODEOWNERS file in .github/, the root or docs/. The rules worked out from the history can be downloaded from “Who knows this path”.</p>}
      {c?.path && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="m-0 type-ui">
              Its {many(c.rules, "rule names", "rules name")} an owner for <span className="font-semibold tnum">{grouped(c.covered)}</span> of the {grouped(c.files)} files at HEAD ({Math.round(c.covered_share * 100)}%).
            </p>
            <Meter value={c.covered_share} label="Share of the files at HEAD a rule names an owner for" />
          </div>
          <section className="flex flex-col gap-2">
            <h3 className="m-0 type-eyebrow">Owners it names</h3>
            <p className="m-0 type-caption">
              {many(c.named, "owner", "owners")}: {grouped(c.not_active)} no longer Active, {grouped(c.unknown)} with no commit on the default branch, {many(c.teams, "team", "teams")}, which cannot be checked from the commits.
            </p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0 type-ui">
              {(all ? c.owners : c.owners.slice(0, SHOWN)).map((o) => (
                <li key={o.name} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {o.person ? <Name p={o.person} onOpen={opens.person} /> : <span className="mono truncate">{o.name}</span>}
                    {o.team ? <Pill tone="neutral">team</Pill> : o.person ? <PresenceBadge state={o.state} last={o.last_commit} /> : <Pill tone="warning">no commits</Pill>}
                  </span>
                  <span className="flex-none type-caption tnum">{many(o.files, "file", "files")}</span>
                </li>
              ))}
            </ul>
            {c.owners.length > SHOWN && <Button label={all ? "Show fewer" : `Show all ${grouped(c.owners.length)}`} variant="ghost" size="sm" onClick={() => setAll(!all)} />}
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="m-0 type-eyebrow">Where the history disagrees</h3>
            <p className="m-0 type-caption">
              Of the {many(c.folders_checked, "folder", "folders")} the commits of {WINDOW_WORDS[c.history_from] ?? c.history_from} give owners to, the file names none of them for {grouped(c.disagree_total)}
              {c.folders_teams > 0 ? `; ${many(c.folders_teams, "folder is", "folders are")} owned by a team and not checked` : ""}.
            </p>
            {c.disagree.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {c.disagree.map((d) => (
                  <li key={d.folder} className="flex flex-col gap-1">
                    <button type="button" onClick={() => opens.folder(d.folder === "/" ? "" : d.folder)} className="plain-button hit mono w-fit max-w-full truncate type-ui text-primary hover:underline hover:underline-offset-4">
                      {d.folder}
                    </button>
                    <span className="type-caption">The file: {d.file_owners.length > 0 ? d.file_owners.join(" ") : "no one"}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 type-caption">
                      The history:
                      {d.history.map((p) => (
                        <Name key={p.id} p={p} onOpen={opens.person} />
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Panel>
  );
}
