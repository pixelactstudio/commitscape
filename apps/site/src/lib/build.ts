/** Seconds as the time a Build has left: "under a minute", "about 3 min". */
export function leftWords(seconds: number): string {
  if (seconds < 60) return "under a minute";
  const m = Math.round(seconds / 60);
  return m < 60 ? `about ${m} min` : `about ${Math.round(m / 6) / 10} h`;
}

/** How long a running Build has left, as the start of a sentence; null when nobody can say. */
export function leftOf(
  progress: { state: string; left: number | null } | null | undefined,
): string | null {
  if (progress?.state !== "running" || progress.left === null) return null;
  const words = leftWords(progress.left);
  return `${words[0]?.toUpperCase()}${words.slice(1)}`;
}
