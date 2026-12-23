import { useMemo } from "react";
import { grouped } from "../format";
import { estateFiles, type Project } from "./estate-geometry";
import { FilesLand } from "./FilesLand";

export type EstateProps = {
  projects: readonly Project[];
  label: string;
  width?: number;
  height: number;
  /** Names only the projects nobody looks after, where there is room for no more. */
  onlyNobody?: boolean;
  /** Names only these projects, where there are too many for every island to have one. */
  named?: ReadonlySet<string>;
  /** Leaves out the words under a name that say who looks after it, when one line says it for most. */
  bare?: boolean;
  /** The widest a column may be drawn, in pixels: wider where there are few islands. */
  maxCell?: number;
  onSelect?: (project: string) => void;
};

const NAMED_AT_MOST = 40;

/**
 * Everything an organisation has: an island a project, a column a thousand lines, taller where the
 * code changed more often. Nobody looking after it is flat and rust, one person amber, two or more
 * green, and the names say the same.
 */
export function Estate(props: EstateProps) {
  const { projects, label, height, onSelect } = props;
  const { files, tallest } = useMemo(() => estateFiles(projects), [projects]);
  const by = (name: string) => projects.find((p) => p.name === name)!;
  const crowded = projects.length > NAMED_AT_MOST;
  return (
    <FilesLand
      files={files}
      width={props.width}
      height={height}
      label={label}
      layout={{ turn: 0.6, gap: props.onlyNobody ? 8 : 6, tallest }}
      top={30}
      bottom={24}
      rise={40}
      maxCell={props.maxCell ?? 10}
      flat={(i, l) => by(l.islands[l.columns[i]!.island]!.name).owners.length === 0}
      tone={(i, l) => {
        const owners = by(l.islands[l.columns[i]!.island]!.name).owners.length;
        return owners === 0 ? "status-act" : owners === 1 ? "data-quiet" : "data-amount-5";
      }}
      names={(island, l) => {
        const project = by(l.islands[island]!.name);
        const n = project.owners.length;
        if (crowded || (props.onlyNobody && n > 0)) return null;
        if (props.named && !props.named.has(project.name)) return null;
        return {
          name: project.name,
          quiet: n > 1,
          first: n === 0,
          must: true,
          detail: props.bare
            ? undefined
            : n > 1
              ? undefined
              : n
                ? `only ${project.owners[0]!.split(" ")[0]}`
                : "nobody",
          detailTone: n ? "text-secondary" : "text-act",
        };
      }}
      describe={(i, l) => {
        const project = by(l.islands[l.columns[i]!.island]!.name);
        const owners = project.owners.length ? project.owners.join(", ") : "Nobody looks after it";
        return {
          title: project.name,
          detail: `${owners}.${project.bot ? ` Only a bot: ${project.bot}.` : ""} ${project.size ?? `${grouped(project.lines)} lines`}`,
        };
      }}
      onSelect={onSelect && ((column) => onSelect(files[column[0]!]!.folder))}
      text={
        <ul>
          {projects.map((p) => (
            <li key={p.name}>{`${p.name}: ${p.owners.join(", ") || "nobody looks after it"}`}</li>
          ))}
        </ul>
      }
    />
  );
}
