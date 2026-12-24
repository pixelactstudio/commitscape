import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CURVE, MOVE } from "../../motion/constants";
import { Toast } from "../Toast";
import type { Note } from "./model";

const Notify = createContext<(note: Note) => void>(() => {});

/** Says what just happened, at the bottom of the window. */
export function useNotify(): (note: Note) => void {
  return useContext(Notify);
}

const STAYS = 6000;

const curve = (points: readonly number[]) => `cubic-bezier(${points.join(", ")})`;

type Shown = Note & { id: number };

/** Holds the one toast on screen: it stays six seconds or while the pointer is on it, and a working one until it is done. */
export function ToastHost({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [leaving, setLeaving] = useState<readonly Shown[]>([]);
  const [held, setHeld] = useState(false);
  const came = useRef<EventTarget | null>(null);
  const last = useRef<Shown | null>(null);
  const put = useCallback((next: Shown | null) => {
    const before = last.current;
    last.current = next;
    if (before) setLeaving((others) => [...others, before]);
    setShown(next);
  }, []);
  const notify = useCallback(
    (note: Note) => {
      setHeld(false);
      put({ ...note, id: (last.current?.id ?? 0) + 1 });
    },
    [put],
  );
  useEffect(() => {
    if (!shown || held || shown.kind === "working") return;
    const timer = setTimeout(() => put(null), STAYS);
    return () => clearTimeout(timer);
  }, [shown, held, put]);
  const gone = useCallback(
    (id: number) => setLeaving((others) => others.filter((note) => note.id !== id)),
    [],
  );
  return (
    <Notify value={notify}>
      {children}
      <section
        aria-label="Notifications"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-22 z-60 flex justify-center px-4 sm:bottom-6"
      >
        {[...leaving, ...(shown ? [shown] : [])].map((note) => (
          <Moving key={note.id} id={note.id} out={note !== shown} onGone={gone}>
            <div
              className="pointer-events-auto"
              onPointerEnter={() => setHeld(true)}
              onPointerLeave={() => setHeld(false)}
              onFocus={(e) => {
                setHeld(true);
                if (!e.currentTarget.contains(e.relatedTarget)) came.current = e.relatedTarget;
              }}
              onBlur={() => setHeld(false)}
            >
              <Toast
                kind={note.kind}
                text={note.text}
                action={
                  note.action && {
                    label: note.action.label,
                    onClick: () => {
                      setHeld(false);
                      put(null);
                      if (came.current instanceof HTMLElement) came.current.focus();
                      came.current = null;
                      note.action?.onClick();
                    },
                  }
                }
              />
            </div>
          </Moving>
        ))}
      </section>
    </Notify>
  );
}

/** Lets a toast rise as it comes and fade as it goes, and says when it is gone. */
function Moving({
  id,
  out,
  onGone,
  children,
}: {
  id: number;
  out: boolean;
  onGone: (id: number) => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.animate(
      [{ opacity: 0, ...(calm ? {} : { transform: "translateY(8px)" }) }, { opacity: 1 }],
      { duration: (calm ? MOVE.quick : MOVE.calm) * 1000, easing: curve(CURVE.arrive) },
    );
  }, []);
  useEffect(() => {
    if (!out) return;
    const fade = box.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: MOVE.quick * 1000,
      easing: curve(CURVE.leave),
      fill: "forwards",
    });
    if (fade) fade.onfinish = () => onGone(id);
    return () => fade?.cancel();
  }, [out, id, onGone]);
  return <div ref={box}>{children}</div>;
}
