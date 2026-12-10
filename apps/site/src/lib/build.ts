/** Seconds as the time a Build has left: "under a minute", "about 3 min". */
export function leftWords(seconds: number): string {
  if (seconds < 60) return "under a minute";
  const m = Math.round(seconds / 60);
  return m < 60 ? `about ${m} min` : `about ${Math.round(m / 6) / 10} h`;
}
