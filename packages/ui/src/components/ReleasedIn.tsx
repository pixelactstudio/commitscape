import type { Released } from "@commitscape/data";
import { useLazyData } from "../data";
import { Pill } from "../kit/primitives";

/** The release a commit first shipped in, asked of `/api/released` once per commit shown: the first stable release of the main family, else the first tag that holds it; "not released yet" when no tag does, nothing while it loads or when the Report cannot say. */
export function ReleasedIn({ sha, name }: { sha: string; name?: string | null }) {
  const asked = useLazyData<Released>(name === undefined ? "/api/released" : null, { sha });
  if (name !== undefined) return name ? <Pill title={`First shipped in ${name}`}>{name}</Pill> : null;
  const r = asked.data;
  if (!r) return null;
  const held = r.stable ?? r.any;
  if (!held) return r.why === "no tag holds this commit yet" ? <span className="type-caption">not released yet</span> : null;
  return <Pill title={`First shipped in ${held.name}${held.days !== null ? `, ${Math.round(held.days)} days after it was made` : ""}`}>{held.name}</Pill>;
}
