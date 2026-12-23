import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CURVE, MOVE } from "../../motion/constants";
import { Toast } from "../Toast";
import type { Note } from "./model";

const Notify = createContext<(note: Note) => void>(() => {});

/** Says what just happened, at the bottom of the window. */
export function useNotify(): (note: Note) => void {
  return useContext(Notify);
}

const STAYS = 6000;

/** Holds the one toast on screen: it stays six seconds or while the pointer is on it, and a working one until it is done. */
export function ToastHost({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<(Note & { id: number }) | null>(null);
  const [held, setHeld] = useState(false);
  const calm = useReducedMotion();
  const came = useRef<EventTarget | null>(null);
  const notify = useCallback((note: Note) => {
    setHeld(false);
    setShown({ ...note, id: Date.now() });
  }, []);
  useEffect(() => {
    if (!shown || held || shown.kind === "working") return;
    const timer = setTimeout(() => setShown(null), STAYS);
    return () => clearTimeout(timer);
  }, [shown, held]);
  return (
    <Notify value={notify}>
      {children}
      <section
        aria-label="Notifications"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-22 z-60 flex justify-center px-4 sm:bottom-6"
      >
        <AnimatePresence>
          {shown && (
            <motion.div
              key={shown.id}
              className="pointer-events-auto"
              initial={{ opacity: 0, y: calm ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: MOVE.quick, ease: CURVE.leave } }}
              transition={{ duration: calm ? MOVE.quick : MOVE.calm, ease: CURVE.arrive }}
              onPointerEnter={() => setHeld(true)}
              onPointerLeave={() => setHeld(false)}
              onFocus={(e) => {
                setHeld(true);
                if (!e.currentTarget.contains(e.relatedTarget)) came.current = e.relatedTarget;
              }}
              onBlur={() => setHeld(false)}
            >
              <Toast
                kind={shown.kind}
                text={shown.text}
                action={
                  shown.action && {
                    label: shown.action.label,
                    onClick: () => {
                      setHeld(false);
                      setShown(null);
                      if (came.current instanceof HTMLElement) came.current.focus();
                      came.current = null;
                      shown.action?.onClick();
                    },
                  }
                }
              />
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </Notify>
  );
}
