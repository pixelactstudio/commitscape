import { useState } from "react";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Search } from "lucide-react";
import { NOT_IN_REPORT, type Params, type People, type RiskPerson } from "@commitscape/data";
import { Name, Path } from "../components/Name";
import { PresenceBadge } from "../components/Presence";
import { useLazyData } from "../data";
import { ICON } from "../design/tokens";
import { compact, date, grouped, many } from "../format";
import { Meter, Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { NumberCell, NumberStrip } from "../screens/kit";
import { percent, StackBar, STATE_COLOUR } from "./charts";
import { folderLabel } from "./lookup";
import { CELL, FIRST, Folder, Head, LAST, Table, type Open } from "./table";

const PICKS = 8;

const SHOWN = 15;

const more = (shown: number, total: number) => (total > shown ? <p className="m-0 type-caption">The first {shown} of {grouped(total)}.</p> : null);

/** "If this person left": pick someone, by search or from the top contributors, and see the folders and lines they hold alone or lead, the Hotspots they own and the files only they changed. */
export function IfLeft({ asked, id, onPick, span, opens }: { asked: Params; id: number | undefined; onPick: (id: number | undefined) => void; span: string; opens: Open }) {
  const window = { window: asked.window, from: asked.from, to: asked.to };
  const people = useLazyData<People>("/api/people", window);
  const [text, setText] = useState("");
  const rows = people.data?.people ?? [];
  const q = text.trim().toLowerCase();
  const found = q ? rows.filter((r) => r.person.name.toLowerCase().includes(q) || (r.person.login ?? "").toLowerCase().includes(q)).slice(0, PICKS) : rows.slice(0, PICKS);
  return (
    <Panel title="If this person left" description={`Pick a person to see what only they know, ${span}`}>
      <div className="flex flex-col gap-2">
        <TextInput label="Find a person" isLabelHidden placeholder="Name or login" value={text} onChange={setText} hasClear width="100%" autoComplete="off" startIcon={<Search size={ICON.sm} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />} />
        <ul aria-label={q ? "People found" : "Top contributors"} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {found.map((r) => (
            <li key={r.person.id}>
              <button type="button" onClick={() => onPick(r.person.id === id ? undefined : r.person.id)} aria-pressed={r.person.id === id} className={`plain-button row-hover inline-flex h-8 items-center gap-1.5 rounded-md border px-2 type-caption ${r.person.id === id ? "border-brand-line bg-brand-soft text-primary" : "border-line"}`}>
                <span className="truncate">{r.person.name}</span>
                <span className="tnum text-secondary" title="Commits without Bulk Commits, as the Risk map counts them">{grouped(r.commits - (r.bulk ?? 0))}</span>
              </button>
            </li>
          ))}
          {people.data && found.length === 0 && <li className="type-caption">Nobody matches.</li>}
        </ul>
      </div>
      {id === undefined ? <Quiet>Pick a person above.</Quiet> : <Held id={id} window={window} span={span} opens={opens} />}
    </Panel>
  );
}

function Held({ id, window, span, opens }: { id: number; window: Params; span: string; opens: Open }) {
  const got = useLazyData<RiskPerson>("/api/risk/person", { ...window, id });
  const p = got.data;
  if (got.error) return <Quiet>{got.error === NOT_IN_REPORT ? `No answer for this person ${span}: they made no commit in it, or this is a Shared Report, which holds the top 30 contributors of each Window only.` : got.error}</Quiet>;
  if (!p || got.stale) return <Skeleton height={220} />;
  const k = p.knowledge;
  const fileTotal = p.lists?.files?.total ?? p.files.length;
  return (
    <div className="flex min-w-0 flex-col gap-4" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <Name p={p.person} onOpen={opens.person} size={20} />
        <PresenceBadge state={p.state} last={p.last_commit} />
        <span className="type-caption">
          {many(p.commits, "commit", "commits")} {span}
          {p.last_commit ? `; last on ${date(p.last_commit)}` : ""}
        </span>
      </div>
      <NumberStrip>
        <NumberCell id="owned" value={percent(k.owned_share)} label="of code lines they own" note={`${compact(k.owned_lines)} lines in ${many(k.owned_files, "file", "files")}, over the whole history`} />
        <NumberCell id="now" value={percent(k.without_active_now_share)} label="of code has no Active owner now" note={`${compact(k.without_active_now)} of ${compact(k.code_lines)} lines`} />
        <NumberCell id="after" value={percent(k.without_active_after_share)} label="would have none if they left" note={`${compact(k.without_active_after)} lines, ${compact(Math.max(0, k.without_active_after - k.without_active_now))} more`} />
        <NumberCell id="alone" value={grouped(fileTotal)} label="files only they changed" note={span} />
      </NumberStrip>
      <StackBar
        label="Code lines without an Active main owner, now and if they left"
        unit="lines"
        parts={[
          { key: "now", label: "No Active owner now", value: k.without_active_now, colour: STATE_COLOUR.gone },
          { key: "more", label: "Also none if they left", value: Math.max(0, k.without_active_after - k.without_active_now), colour: STATE_COLOUR.quiet },
          { key: "rest", label: "Still an Active owner", value: Math.max(0, k.code_lines - k.without_active_after), colour: STATE_COLOUR.active },
        ]}
      />
      <div className="flex flex-col gap-gutter">
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="m-0 type-eyebrow">Folders they hold alone or lead</h3>
          {p.folders.length === 0 ? (
            <p className="m-0 type-caption">None {span}.</p>
          ) : (
            <Table
              caption="Folders they hold alone or lead"
              head={
                <>
                  <Head className="ps-5">Folder</Head>
                  <Head className="w-36">Their commits</Head>
                  <Head align="end" className="w-20">Lines</Head>
                  <Head align="end" className="w-24 pe-5">Bus Factor</Head>
                </>
              }
            >
              {p.folders.slice(0, SHOWN).map((f) => (
                <tr key={f.folder} className="row-hover">
                  <th scope="row" className={FIRST}>
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <Folder folder={f.folder} opens={opens} />
                      {f.alone && <Pill tone="warning">alone</Pill>}
                    </span>
                  </th>
                  <td className={CELL}>
                    <span className="flex flex-col gap-1">
                      <span className="tnum">
                        {percent(f.share)} <span className="type-caption">of {grouped(f.commits)}</span>
                      </span>
                      <Meter value={f.share} label={`${folderLabel(f.folder)}, their share of commits`} tone="neutral" />
                    </span>
                  </td>
                  <td className={`${CELL} text-end`}>{compact(f.lines)}</td>
                  <td className={`${CELL} ${LAST} text-end`}>{grouped(f.bus_factor)}</td>
                </tr>
              ))}
            </Table>
          )}
          {more(Math.min(SHOWN, p.folders.length), p.lists?.folders?.total ?? p.folders.length)}
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="m-0 type-eyebrow">Hotspots they own</h3>
          {p.hotspots.length === 0 ? (
            <p className="m-0 type-caption">None {span}.</p>
          ) : (
            <Table
              caption="Hotspots they own"
              head={
                <>
                  <Head className="ps-5">File</Head>
                  <Head className="w-28">Their changes</Head>
                  <Head align="end" className="w-20 pe-5">Lines</Head>
                </>
              }
            >
              {p.hotspots.slice(0, SHOWN).map((h) => (
                <tr key={h.path} className="row-hover">
                  <th scope="row" className={FIRST}>
                    <span className="flex max-w-[36rem] min-w-0" title={h.path}>
                      <Path path={h.path} onOpen={opens.path} />
                    </span>
                  </th>
                  <td className={CELL}>
                    {grouped(h.theirs)} of {grouped(h.churn)}
                    <span className="block type-caption">{percent(h.share)}</span>
                  </td>
                  <td className={`${CELL} ${LAST} text-end`}>{grouped(h.lines)}</td>
                </tr>
              ))}
            </Table>
          )}
          {more(Math.min(SHOWN, p.hotspots.length), p.lists?.hotspots?.total ?? p.hotspots.length)}
        </section>
      </div>
      <section className="flex min-w-0 flex-col gap-2">
        <h3 className="m-0 type-eyebrow">Files only they changed {span}</h3>
        {p.files.length === 0 ? (
          <p className="m-0 type-caption">None.</p>
        ) : (
          <>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {p.files.slice(0, 20).map((f) => (
                <li key={f.path} className="flex min-w-0 items-center justify-between gap-3">
                  <span className="min-w-0 break-all">
                    <Path path={f.path} onOpen={opens.path} />
                  </span>
                  <span className="flex-none type-caption tnum">
                    {f.role}, {compact(f.lines)} lines, {many(f.commits, "commit", "commits")}
                  </span>
                </li>
              ))}
            </ul>
            {fileTotal > 20 && <p className="m-0 type-caption">The first 20 of {grouped(fileTotal)}, the most changed first.</p>}
          </>
        )}
      </section>
    </div>
  );
}
