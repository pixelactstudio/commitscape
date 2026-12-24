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
