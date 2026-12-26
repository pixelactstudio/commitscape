const LATEST = 4000;

/** Does `work` once the page has loaded and the browser has nothing better to do, or four seconds after it loaded. */
export function afterIdle(work: () => void): void {
  const idle = () => {
    if ("requestIdleCallback" in window) window.requestIdleCallback(work, { timeout: LATEST });
    else setTimeout(work, LATEST / 4);
  };
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}

const UNSEEN_MS = 100;

const UNPAINTED_MS = 2000;

/** Does `work` once the browser has painted the page, or a tenth of a second from now in a tab behind others, which is not painted. */
export function oncePainted(work: () => void): void {
  if (performance.getEntriesByType("paint").length > 0) return work();
  let done = false;
  const painted = new PerformanceObserver(() => setTimeout(now));
  const now = () => {
    if (done) return;
    done = true;
    painted.disconnect();
    work();
  };
  painted.observe({ type: "paint" });
  setTimeout(now, document.visibilityState === "visible" ? UNPAINTED_MS : UNSEEN_MS);
}
