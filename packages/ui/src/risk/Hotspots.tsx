import { useState } from "react";
import type { Params, Risk } from "@commitscape/data";
import { useLazyData } from "../data";
import { compact, grouped, many } from "../format";
import {
  Cell,
  Meter,
  MoreLink,
  Presence,
  Rows,
  Section,
  SecHead,
  SectionState,
  Segmented,
  Spark,
  Th,
  Tr,
} from "../sheet";
import { hotspotsWhy, pct } from "./model";
import { FileName, Who, type Open } from "./parts";
import { useIsYou } from "../story/context";

const FIRST_PAGE = 8;

type Rank = "lines" | "complexity";

/** The Hotspots, ranked by churn times lines or times Complexity: a month each of their churn, their size, fixes, authors and main owner with Presence, and their score against the first. */
export function Hotspots({
  risk,
  asked,
  opens,
  rank,
  onRank,
}: {
  risk: Risk;
  asked: Params;
  opens: Open;
  rank: Rank;
  onRank: (r: Rank) => void;
}) {
  const [all, setAll] = useState(false);
  const isYou = useIsYou();
  const total = risk.lists.hotspots?.total ?? risk.hotspots.length;
  const more = useLazyData<Risk>(all && total > risk.hotspots.length ? "/api/risk" : null, {
    ...asked,
    list: "hotspots",
    top: Math.min(total, 500),
  });
  const list = all && more.data ? more.data.hotspots : risk.hotspots;
  const rows = all ? list : list.slice(0, FIRST_PAGE);
  const key = rank === "complexity" ? "complexity_score" : "score";
  const best = Math.max(1, ...list.map((h) => h[key]));
  const left = total - rows.length;
  const tail = list.slice(FIRST_PAGE);
  const range =
    tail.length > 0
      ? `, ${compact(tail[0]?.[key] ?? 0)} to ${compact(tail.at(-1)?.[key] ?? 0)} points`
      : "";
  return (
    <Section label="The Hotspots">
      <div className="flex w-full min-w-0 flex-col gap-3">
        <SecHead
          title="The Hotspots"
          right={
            <Segmented
              label="Rank the Hotspots by"
              value={rank}
              onChange={onRank}
              options={[
                { value: "lines", label: "Churn × lines" },
                { value: "complexity", label: "Churn × Complexity" },
              ]}
            />
          }
        />
        {rows.length === 0 ? (
          <SectionState title="No Hotspot in this Window" text={hotspotsWhy(risk)} />
        ) : (
          <div className="w-full overflow-x-auto">
            <div className="flex min-w-[940px] flex-col">
              <Th>
                <Cell w={20}>#</Cell>
                <Cell grow>File</Cell>
                <Cell w={132} num>
                  Churn
                </Cell>
                <Cell w={56} num>
                  {rank === "complexity" ? "Complexity" : "Lines"}
                </Cell>
                <Cell w={76} num>
                  Fix commits
                </Cell>
                <Cell w={52} num>
                  Authors
                </Cell>
                <Cell w={170}>Main owner</Cell>
                <Cell w={62}>Presence</Cell>
                <Cell w={112} num>
                  Score
                </Cell>
              </Th>
              <Rows label="Hotspots">
                {rows.map((h, i) => (
                  <Tr key={h.path} you={isYou(h.owner?.person)}>
                    <Cell w={20} className="t-small text-ink-3 tabular-nums">
                      {i + 1}
                    </Cell>
                    <Cell grow>
                      <FileName path={h.path} onOpen={opens.path} icon />
                    </Cell>
                    <Cell w={132} num className="gap-2.5 t-body-m text-ink">
                      <Spark
                        values={h.churn_by}
                        width={78}
                        height={18}
                        tone="brand"
                        label={`${h.path}: commits a month, ${h.churn_by.join(", ")}`}
                      />
                      <span className="min-w-[22px]">{grouped(h.churn)}</span>
                    </Cell>
                    <Cell w={56} num className="t-body text-ink">
                      {rank === "complexity" ? compact(h.complexity) : grouped(h.lines)}
                    </Cell>
                    <Cell w={76} num className="gap-1.5 t-body text-ink">
                      {grouped(h.fixes)}
                      <span className="w-8 t-small text-ink-3">
                        {h.churn > 0 ? pct(h.fixes / h.churn) : ""}
                      </span>
                    </Cell>
                    <Cell w={52} num className="t-body text-ink">
                      {grouped(h.authors)}
                    </Cell>
                    <Cell w={170}>
                      {h.owner ? (
                        <Who p={h.owner.person} onOpen={opens.person} aux={pct(h.owner.share)} />
                      ) : (
                        <span className="t-small text-ink-3">Nobody</span>
                      )}
                    </Cell>
                    <Cell w={62}>{h.owner && <Presence of={h.owner.state} />}</Cell>
                    <Cell w={112} num className="gap-2.5">
                      <Meter value={h[key]} max={best} width={56} />
                      <span className="w-10 t-body-m text-ink">{compact(h[key])}</span>
                    </Cell>
                  </Tr>
                ))}
              </Rows>
            </div>
          </div>
        )}
        {(left > 0 || all) && rows.length > 0 && (
          <div className="flex h-9 w-full items-center justify-between border-t border-rule px-2">
            <span className="t-small text-ink-3">
              {all
                ? more.data === null && total > risk.hotspots.length
                  ? "Reading the rest…"
                  : `All ${many(total, "Hotspot", "Hotspots")}`
                : `${many(left, "more Hotspot", "more Hotspots")}${range}`}
            </span>
            <MoreLink onClick={() => setAll((a) => !a)}>
              {all ? `The first ${FIRST_PAGE}` : `All ${grouped(total)}`}
            </MoreLink>
          </div>
        )}
      </div>
    </Section>
  );
}
