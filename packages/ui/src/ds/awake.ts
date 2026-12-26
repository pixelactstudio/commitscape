import { useSyncExternalStore } from "react";

const SIGNS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
const ONCE = { capture: true, passive: true };

let awake = false;
const told = new Set<() => void>();

const listening = (on: boolean) => {
  for (const sign of SIGNS)
    if (on) window.addEventListener(sign, wake, ONCE);
    else window.removeEventListener(sign, wake, ONCE);
};

/** Whether an event comes from somebody at the page. A browser also tells of a pointer that moved by nothing, when a page is drawn under one that rests. */
export const isSign = (e: { type: string; movementX?: number; movementY?: number }): boolean =>
  e.type !== "pointermove" || !!e.movementX || !!e.movementY;

function wake(e: Event) {
  if (!isSign(e)) return;
  awake = true;
  listening(false);
  for (const tell of told) tell();
}

function subscribe(tell: () => void) {
  told.add(tell);
  if (told.size === 1 && !awake) listening(true);
  return () => {
    told.delete(tell);
    if (told.size === 0) listening(false);
  };
}

/** Whether somebody has moved the pointer, pressed a key or touched the page yet: what is only needed then can wait for it. */
export const useAwake = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => awake,
    () => false,
  );
