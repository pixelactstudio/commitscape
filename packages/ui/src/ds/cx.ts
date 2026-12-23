export function cx(...parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export const ring = "focused:outline-2 focused:outline-solid focused:outline-primary";

export const ringInside = `${ring} focused:-outline-offset-2`;

export const ringAround = `${ring} focused:outline-offset-2`;

export const rowRing =
  "has-[[data-stretch]:focus-visible]:outline-2 has-[[data-stretch]:focus-visible]:outline-solid has-[[data-stretch]:focus-visible]:-outline-offset-2 has-[[data-stretch]:focus-visible]:outline-primary data-[preview~=focus]:outline-2 data-[preview~=focus]:outline-solid data-[preview~=focus]:-outline-offset-2 data-[preview~=focus]:outline-primary";
