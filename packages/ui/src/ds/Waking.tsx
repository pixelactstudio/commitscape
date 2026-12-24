import {
  cloneElement,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

type Face = ReactElement<ButtonHTMLAttributes<HTMLButtonElement> & { "data-wakes"?: string }>;

/**
 * A button that opens something, drawn as it is and with nothing behind it until it is used: the code of what it opens
 * is fetched when the pointer or the focus reaches it. The first press puts the real one in its place, with the focus,
 * and presses that. `open` from outside does the same without a press, one draw after the real one stands (`put`).
 */
export function Waking({
  has,
  face,
  load,
  open = false,
  children,
}: {
  has: "dialog" | "menu" | "listbox";
  face: ReactElement;
  load: () => Promise<void>;
  open?: boolean;
  children: (face: ReactElement, put: boolean) => ReactNode;
}) {
  const name = useId();
  const [awake, setAwake] = useState(false);
  const [put, setPut] = useState(false);
  const pressed = useRef(false);
  const wake = () =>
    void load().then(
      () => setAwake(true),
      () => undefined,
    );
  const wanted = open && !awake;
  useEffect(() => {
    if (wanted) wake();
  }, [wanted]);
  useLayoutEffect(() => {
    if (!awake) return;
    setPut(true);
    if (!pressed.current) return;
    pressed.current = false;
    const button = document.querySelector<HTMLElement>(`[data-wakes="${name}"]`);
    button?.focus({ preventScroll: true });
    button?.click();
  }, [awake, name]);
  const button = cloneElement(face as Face, { "data-wakes": name });
  if (awake) return children(button, put);
  const ready = () => void load().catch(() => undefined);
  const press = (event: MouseEvent | KeyboardEvent) => {
    event.preventDefault();
    pressed.current = true;
    wake();
  };
  return cloneElement(button, {
    "aria-haspopup": has,
    "aria-expanded": false,
    ...(has === "listbox" ? { role: "combobox" } : {}),
    onPointerEnter: ready,
    onPointerDown: ready,
    onFocus: ready,
    onClick: press,
    onKeyDown: (event) => {
      if (has !== "dialog" && (event.key === "ArrowDown" || event.key === "ArrowUp")) press(event);
    },
  });
}

function Put({ open, children }: { open: boolean; children: (open: boolean) => ReactNode }) {
  const [put, setPut] = useState(false);
  useEffect(() => setPut(true), []);
  return children(open && put);
}

/** What opens over the page, with its code fetched the first time it is wanted. It is put there shut and opened at once, so it takes the focus and gives it back as it does ever after. */
export function Opening({
  open,
  children,
}: {
  open: boolean;
  children: (open: boolean) => ReactNode;
}) {
  const [wanted, setWanted] = useState(open);
  if (open && !wanted) setWanted(true);
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <Put open={open}>{children}</Put>
    </Suspense>
  );
}
