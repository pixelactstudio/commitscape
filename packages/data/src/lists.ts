// Generated from crates/commitscape-report/src/lists.rs by its tests. Do not edit.

export type ListSpec = { name: string; top: number | null; paths: string[]; roles: string[]; default_roles: string[]; strength: string | null };

export const LIST_PARAMS: readonly string[] = ["list","top","offset","sort","prefix","roles","strength"];

export const LIST_TOP_MAX = 1000;

export const ROLE_WORDS: readonly string[] = ["code","test","docs","ci","dependencies"];

export const STRENGTH_WORDS: readonly string[] = ["strong","moderate","weak"];

export const LISTS: Record<string, ListSpec[]> = Object.fromEntries([["/api/overview",[{"default_roles":[],"name":"people","paths":[],"roles":[],"strength":null,"top":100}]],["/api/people",[{"default_roles":[],"name":"people","paths":[],"roles":[],"strength":null,"top":null}]],["/api/person",[{"default_roles":[],"name":"work","paths":["path"],"roles":["role"],"strength":null,"top":20},{"default_roles":[],"name":"areas","paths":["folder"],"roles":[],"strength":null,"top":50}]],["/api/map",[{"default_roles":[],"name":"children","paths":["path"],"roles":["role"],"strength":null,"top":200}]],["/api/file",[{"default_roles":[],"name":"commits","paths":[],"roles":[],"strength":null,"top":30},{"default_roles":[],"name":"owners","paths":[],"roles":[],"strength":null,"top":50},{"default_roles":[],"name":"coupled","paths":["path"],"roles":["role"],"strength":null,"top":12}]],["/api/risk",[{"default_roles":["code"],"name":"hotspots","paths":["path"],"roles":["role"],"strength":null,"top":50},{"default_roles":["code"],"name":"coupling","paths":["first","second"],"roles":["first_role","second_role"],"strength":"strength","top":50},{"default_roles":[],"name":"departed","paths":["folder"],"roles":[],"strength":null,"top":30},{"default_roles":[],"name":"quiet","paths":["folder"],"roles":[],"strength":null,"top":30},{"default_roles":[],"name":"islands","paths":["folder"],"roles":[],"strength":null,"top":30},{"default_roles":[],"name":"folders","paths":["folder"],"roles":[],"strength":null,"top":1000}]],["/api/codeowners",[{"default_roles":[],"name":"rules","paths":[],"roles":[],"strength":null,"top":200}]],["/api/releases",[{"default_roles":[],"name":"tags","paths":["name"],"roles":[],"strength":null,"top":100}]],["/api/release",[{"default_roles":[],"name":"people","paths":[],"roles":[],"strength":null,"top":100},{"default_roles":[],"name":"areas","paths":["folder"],"roles":[],"strength":null,"top":15}]],["/api/deps",[{"default_roles":[],"name":"packages","paths":["name"],"roles":[],"strength":null,"top":1000}]]]);
