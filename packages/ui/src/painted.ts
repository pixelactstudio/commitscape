const PAINTS_IN = 500;

/** Resolves once the browser has shown the page for the first time, or in half a second where it shows nothing, as in a tab behind others. */
export function painted(): Promise<void> {
  return new Promise((done) => {
    if (performance.getEntriesByType("paint").length > 0) return done();
    const watch = new PerformanceObserver(() => {
      watch.disconnect();
      done();
    });
    watch.observe({ type: "paint" });
    setTimeout(done, PAINTS_IN);
  });
}
