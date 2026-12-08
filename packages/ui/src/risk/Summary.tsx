import type { Risk } from "@commitscape/data";
import { compact, grouped, many } from "../format";
import { Panel } from "../kit/layout";
import { NumberCell, NumberStrip } from "../screens/kit";
import { ConcentrationCurve, percent, StackBar, STATE_COLOUR } from "./charts";

/** The Risk answer's headline: how much code there is, how much of it and of the work the Hotspots hold, who knows it, the islands and the coupled pairs. */
export function Headline({ risk, span }: { risk: Risk; span: string }) {
  const s = risk.summary;
  return (
    <section aria-label="Risk in numbers">
      <NumberStrip>
        <NumberCell id="code" value={grouped(s.code_files)} label="code files at HEAD" note={`${compact(s.code_lines)} lines; ${grouped(s.changed_files)} changed ${span}`} />
        <NumberCell id="hotspots" value={grouped(s.hotspots)} label="hotspots in code" note={`${percent(s.hotspot_lines_share)} of code lines, ${percent(s.hotspot_commits_share)} of the ${grouped(s.commits)} commits ${span}`} />
        <NumberCell id="fixes" value={percent(s.hotspot_fix_share)} label="of fix commits touch a hotspot" note={`${grouped(s.hotspot_fix_commits)} of ${many(s.fix_commits, "fix", "fixes")} ${span}`} />
        <NumberCell id="islands" value={grouped(s.islands)} label="knowledge islands" note={`${compact(s.island_lines)} lines one Active person holds, ${span}`} />
        <NumberCell id="coupled" value={grouped(s.coupled_pairs)} label="coupled pairs with code" note={`${grouped(s.cross_folder_pairs)} across folders, ${grouped(s.same_folder_pairs)} in one; ${many(s.test_pairs, "test with its source", "tests with their source")}; ${many(s.groups, "group", "groups")} of ${many(s.grouped_files, "file", "files")}, ${span}`} />
      </NumberStrip>
    </section>
  );
}

/** Who knows the code: its lines by the state of each file's main owner, and how much of the work the busiest files take. */
export function Knowing({ risk, span }: { risk: Risk; span: string }) {
  const s = risk.summary;
  const k = s.knowledge;
  return (
    <div className="grid items-stretch gap-gutter @min-[56rem]:grid-cols-2">
      <Panel title="Who knows the code" description={`${compact(k.lines)} lines of code at HEAD by the state of each file's main owner over the whole history`}>
        <StackBar
          label="Code lines by the state of their main owner"
          unit="lines"
          parts={[
            { key: "active", label: "Active", value: k.active, colour: STATE_COLOUR.active, note: "Main owner made a commit in the last 180 days" },
            { key: "quiet", label: "Quiet", value: k.quiet, colour: STATE_COLOUR.quiet, note: "Main owner's last commit was 180 to 365 days ago" },
            { key: "gone", label: "Gone", value: k.gone, colour: STATE_COLOUR.gone, note: "Main owner has made no commit in 365 days" },
            { key: "nobody", label: "Nobody shares", value: k.nobody, colour: STATE_COLOUR.nobody, note: "No counted commit names an owner" },
          ]}
        />
        <dl className="m-0 grid grid-cols-2 gap-3 @min-[30rem]:grid-cols-4">
          {(
            [
              ["Active", k.active, k.active_share],
              ["Quiet", k.quiet, k.quiet_share],
              ["Gone", k.gone, k.gone_share],
              ["Nobody", k.nobody, k.nobody_share],
            ] as const
          ).map(([label, lines, share]) => (
            <div key={label} className="flex flex-col">
              <dt className="type-caption">{label}</dt>
              <dd className="m-0 type-ui tnum text-primary">
                {compact(lines)} lines, {percent(share)}
              </dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Where the changes go" description={`The share of changes the busiest files take, ${span}; ${grouped(s.changed_files)} files changed`}>
        {s.concentration.length === 0 || s.changed_files === 0 ? (
          <p className="m-0 type-caption">No file changed {span}.</p>
        ) : (
          <ConcentrationCurve label="Share of changes by the busiest share of files" points={s.concentration} />
        )}
      </Panel>
    </div>
  );
}
