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

const PAINTS_IN = 100;

/** Does `work` once the browser has painted the page, or a tenth of a second from now where it paints nothing, as in a tab behind others. */
export function oncePainted(work: () => void): void {
  let done = false;
  const now = () => {
    if (done) return;
    done = true;
    work();
  };
  if (performance.getEntriesByType("paint").length > 0) return now();
  requestAnimationFrame(() => setTimeout(now));
  setTimeout(now, PAINTS_IN);
}
