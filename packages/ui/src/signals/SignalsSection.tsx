import { Suspense, useState } from "react";
import type { GrowthLine, Signals } from "@commitscape/data";
import { AreaTrend, type Point } from "../charts/Trend";
import { useSection, type Section as Aside } from "../data";
import { date, grouped } from "../format";
import { Badge } from "../sheet/atoms";
import { Segmented } from "../sheet/controls";
import { Col, Kv, Rows, RuleV, SecHead, Section } from "../sheet/layout";
import { monthLabel } from "../sheet/chart";
import { SectionState, SkelRows } from "../sheet/states";
import { missing, monthly } from "./model";

const OUT = "text-ink underline-offset-2 hover:underline";

function Out({ href, children }: { href: string | null; children: string }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={OUT}>
      {children}
    </a>
  );
}

function NotRead({ why }: { why: string | null }) {
  return <p className="m-0 t-body text-ink-3">{why ?? "Not read."}</p>;
}

function ScorecardBlock({ s }: { s: Signals }) {
  const card = s.scorecard;
  return (
    <>
      <SecHead
        title="OpenSSF Scorecard"
        sub={card ? `Scored ${card.date}.` : "Security practices, checked by OpenSSF."}
      />
      {!card ? (
        <div className="flex flex-col gap-2">
          <Badge outline>Not scored</Badge>
          <NotRead why={missing(s, "scorecard")} />
        </div>
      ) : (
        <>
          <div className="flex items-baseline gap-1">
            <span className="t-figure-l text-ink tabular-nums">{card.score.toFixed(1)}</span>
            <span className="t-small text-ink-3">of 10</span>
          </div>
          <Rows>
            {[...card.checks]
              .sort((a, b) => (a.score ?? 11) - (b.score ?? 11) || a.name.localeCompare(b.name))
              .map((c) => (
                <div key={c.name} title={c.reason} className="flex h-8 items-center gap-3">
                  <span className="min-w-0 flex-1 truncate t-body">
                    <Out href={c.url}>{c.name}</Out>
                  </span>
                  <span className="t-body font-medium text-ink tabular-nums">
                    {c.score === null ? "–" : c.score}
                  </span>
                </div>
              ))}
          </Rows>
          <Out href={card.url}>The whole result</Out>
        </>
      )}
    </>
  );
}

function CommunityBlock({ s }: { s: Signals }) {
  const c = s.community;
  return (
    <>
      <SecHead title="Community standards" sub="The files GitHub looks for." />
      {!c ? (
        <NotRead why={missing(s, "community")} />
      ) : (
        <Rows>
          {c.files.map((f) => (
            <div key={f.name} className="flex h-8 items-center gap-3">
              <span className="min-w-0 flex-1 truncate t-body">
                <Out href={f.url || null}>{f.name}</Out>
              </span>
              <span className={f.found ? "t-small text-ink-2" : "t-small text-ink-3"}>
                {f.found ? "Found" : "Missing"}
              </span>
            </div>
          ))}
        </Rows>
      )}
    </>
  );
}

function pointsOf(line: GrowthLine, until: number, key: string): Point[] {
  return monthly(line.points, until).map((m) => {
    const d = new Date(m.start * 1000);
    return {
      key: String(m.start),
      label: monthLabel(m.start, true),
      tick: d.getUTCMonth() === 0 ? String(d.getUTCFullYear()) : undefined,
      [key]: m.count,
    };
  });
}

function GrowthBlock({ s }: { s: Signals }) {
  const [which, setWhich] = useState<"stars" | "forks">("stars");
  const line = s[which];
  const word = which === "stars" ? "stars" : "forks";
  return (
    <>
      <SecHead
        title="Stars and forks"
        sub="Over time, from GitHub's lists."
        right={
          <Segmented
            label="Show"
            value={which}
            onChange={setWhich}
            options={[
              { value: "stars", label: "Stars" },
              { value: "forks", label: "Forks" },
            ]}
          />
        }
      />
      {!line ? (
        <NotRead why={missing(s, which)} />
      ) : (
        <>
          <AreaTrend
            points={pointsOf(line, s.read_at, which)}
            series={{
              key: which,
              label: which === "stars" ? "Stars" : "Forks",
              colour: "var(--data)",
            }}
            unit={word}
            height={180}
          />
          <Rows>
            <Kv label="Now" value={grouped(line.total)} aux={`read ${date(s.read_at)}`} />
            {line.sampled && (
              <Kv
                label="Read from"
                value="30 pages"
                aux="spread over the list; the line is drawn between them"
              />
            )}
            {line.listed < line.total && (
              <Kv
                label="Listed"
                value={grouped(line.listed)}
                aux={`GitHub lists only the first ${grouped(line.listed)}`}
              />
            )}
          </Rows>
        </>
      )}
    </>
  );
}

/** How many packages depend on the packages a repository publishes, from deps.dev. */
export function DependentsBlock({ s }: { s: Signals }) {
  const list = s.dependents;
  return (
    <>
      <SecHead
        title="Used by"
        sub="Packages that depend on the ones it publishes, from deps.dev."
      />
      {!list ? (
        <NotRead why={missing(s, "dependents")} />
      ) : list.length === 0 ? (
        <p className="m-0 t-body text-ink-3">
          No package it publishes to npm, crates.io, Maven or PyPI is known to deps.dev.
        </p>
      ) : (
        <Rows>
          {list.map((p) => (
            <div
              key={`${p.ecosystem}:${p.name}`}
              className="flex min-h-[41px] items-center gap-3 py-1"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate t-body text-ink">{p.name}</span>
                <span className="truncate t-small text-ink-3">
                  {p.ecosystem} {p.version}
                </span>
              </span>
              <span className="flex flex-col items-end">
                <span className="t-body font-medium text-ink tabular-nums">{grouped(p.total)}</span>
                <span className="t-small text-ink-3">{grouped(p.direct)} direct</span>
              </span>
            </div>
          ))}
        </Rows>
      )}
    </>
  );
}

function Body({ signals }: { signals: Aside<Signals> }) {
  const s = signals.data;
  if (signals.gathering) return <SkelRows n={4} avatar={false} />;
  if (signals.error)
    return <SectionState kind="error" title="Signals could not be read" text={signals.error} />;
  if (!s)
    return (
      <SectionState
        kind="empty"
        title="Not read"
        text="What others say of a repository is read from GitHub, OpenSSF Scorecard and deps.dev for hosted Reports."
      />
    );
  return (
    <>
      <Col>
        <ScorecardBlock s={s} />
      </Col>
      <RuleV />
      <Col>
        <CommunityBlock s={s} />
      </Col>
      <RuleV />
      <Col>
        <GrowthBlock s={s} />
      </Col>
      <RuleV />
      <Col>
        <DependentsBlock s={s} />
      </Col>
    </>
  );
}

function Loaded() {
  return <Body signals={useSection<Signals>("/api/signals", {})} />;
}

/** The Signals of a repository as a section of Vitals: its OpenSSF Scorecard result, community standards, stars and forks over time and who uses its packages. */
export function SignalsSection({ last = false }: { last?: boolean }) {
  return (
    <Section label="What others say" last={last}>
      <Suspense fallback={<SkelRows n={4} avatar={false} />}>
        <Loaded />
      </Suspense>
    </Section>
  );
}

function UsedByLoaded() {
  const signals = useSection<Signals>("/api/signals", {});
  if (signals.gathering) return <SkelRows n={3} avatar={false} />;
  if (!signals.data)
    return <NotRead why={signals.error ?? "Who uses its packages is read for hosted Reports."} />;
  return <DependentsBlock s={signals.data} />;
}

/** Who uses the packages a repository publishes, as a section of Dependencies. */
export function UsedBySection({ last = false }: { last?: boolean }) {
  return (
    <Section label="Used by" last={last}>
      <Col w={600}>
        <Suspense fallback={<SkelRows n={3} avatar={false} />}>
          <UsedByLoaded />
        </Suspense>
      </Col>
    </Section>
  );
}
