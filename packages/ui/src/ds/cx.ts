export function cx(...parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export const ring = "edge-focus";

export const ringInside = "edge-focus-in";

export const ringAround = "edge-focus-out";

export const rowRing = "edge-row";
