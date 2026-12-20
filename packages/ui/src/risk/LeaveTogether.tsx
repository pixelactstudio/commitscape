import { useState } from "react";
import { UserPlus, X } from "lucide-react";
import type { Params, PersonRow, RiskPeople } from "@commitscape/data";
import { useLazyData } from "../data";
import { compact, many } from "../format";
import * as to from "../to";
import {
  AreaCell,
  Button,
  Cell,
  FileCell,
  FilterSelect,
  Kv,
  Rows,
  SectionState,
  SkelRows,
  Tr,
} from "../sheet";
import { pct } from "./model";

const SHOWN = 5;

/** The ids param of `/api/risk/people` for a set of people, or null for none. */
export function idsParam(ids: readonly number[]): string | null {
  return ids.length === 0 ? null : [...new Set(ids)].sort((a, b) => a - b).join(",");
}

/** What several people leaving at once would leave with no Active holder: pick the people, read `/api/risk/people`. */
export function LeaveTogether({ asked, people }: { asked: Params; people: readonly PersonRow[] }) {
  const [chosen, setChosen] = useState<number[]>([]);
  const ids = idsParam(chosen);
  const left = useLazyData<RiskPeople>(ids === null ? null : "/api/risk/people", {
    window: asked.window,
    from: asked.from,
    to: asked.to,
    ids,
  });
  const active = people.filter((r) => r.state === "active");
  const options = active
    .filter((r) => !chosen.includes(r.person.id))
    .map((r) => ({ value: String(r.person.id), label: r.person.name }));
  const name = (id: number) => people.find((r) => r.person.id === id)?.person.name ?? `#${id}`;
  const r = ids === null ? null : left.data;
  return (
    <div className="flex flex-col gap-3 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="t-small text-ink-2">Several at once:</span>
        {chosen.map((id) => (
          <Button
            key={id}
            size="sm"
            trailing={X}
            onClick={() => setChosen((c) => c.filter((x) => x !== id))}
          >
            {name(id)}
          </Button>
        ))}
        {options.length > 0 && (
          <FilterSelect
            label="Add"
            icon={UserPlus}
            all="Nobody"
            search={options.length > 8 ? "Find a person" : undefined}
            value={null}
            options={options}
            onChange={(v) => v !== null && setChosen((c) => [...c, Number(v)])}
          />
        )}
      </div>
      {ids === null ? null : left.error ? (
        <SectionState kind="error" title="This could not be read" text={left.error} />
      ) : !r ? (
        <SkelRows n={3} />
      ) : (
        <div className="flex flex-col gap-2">
          <Kv
            label="Code lines with no Active main owner"
            value={`${pct(r.knowledge.without_active_after_share)} without them`}
            aux={`${pct(r.knowledge.without_active_now_share)} today`}
          />
          <p className="m-0 t-small text-ink-2">
            {many(r.folders.length, "Area", "Areas")} and {many(r.files.length, "file", "files")}{" "}
            would have no Active holder.
          </p>
          {(r.folders.length > 0 || r.files.length > 0) && (
            <Rows label="Left with no Active holder">
              {r.folders.slice(0, SHOWN).map((f) => (
                <Tr key={`d:${f.folder}`} small>
                  <Cell grow>
                    <AreaCell path={f.folder} to={to.folder(f.folder)} />
                  </Cell>
                  <Cell w={72} num className="t-body text-ink-2">
                    {compact(f.lines)}
                  </Cell>
                </Tr>
              ))}
              {r.files.slice(0, SHOWN).map((f) => (
                <Tr key={`f:${f.path}`} small>
                  <Cell grow>
                    <FileCell path={f.path} to={to.file(f.path)} />
                  </Cell>
                  <Cell w={72} num className="t-body text-ink-2">
                    {compact(f.lines)}
                  </Cell>
                </Tr>
              ))}
            </Rows>
          )}
        </div>
      )}
    </div>
  );
}
