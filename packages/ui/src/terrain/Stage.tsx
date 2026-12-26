import { useEffect, useLayoutEffect, useRef, type PointerEvent, type RefObject } from "react";
import type { Insets } from "./camera";
import { Land, type Moves, type Place, type Shown, type Under } from "./land";
import { Lettering, type Mark } from "./lettering";
import type { Look } from "./look";
import { hang, joinPress, type Press } from "./press";

export type { Insets, Mark, Moves, Place, Shown, Under };

export type StageApi = {
  lay: Land["lay"];
  show: Land["show"];
  home: () => void;
  zoom: (factor: number) => void;
  turn: (by: number) => void;
  point: (under: Under) => void;
  stats: Land["stats"];
  land: Land;
};

export type StageProps = {
  look: Look;
  marks: readonly Mark[];
  chosen: number;
  insets: Insets;
  calm: boolean;
  onPoint: (under: Under, x: number, y: number) => void;
  onPick: (under: Under) => void;
  onReady: (api: StageApi) => void;
  onLand: () => void;
  onLost: () => void;
};

type Hold = {
  x: number;
  y: number;
  t: number;
  vx: number;
  vy: number;
  button: number;
};

type Parts = { land: Land; names: Lettering };

const WATER: Under = { rank: -1, island: -1 };

function useHands(parts: RefObject<Parts | null>, props: RefObject<StageProps>) {
  const holds = useRef(new Map<number, Hold>());
  const press = useRef({ x: 0, y: 0, moved: false, turning: false });
  const pinch = useRef<{ far: number; angle: number; y: number } | null>(null);

  const two = () => {
    const [a, b] = [...holds.current.values()];
    if (!a || !b) return null;
    return {
      far: Math.hypot(a.x - b.x, a.y - b.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
  };
  const spot = (e: PointerEvent<HTMLElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const under = (x: number, y: number): Under => {
    const p = parts.current;
    if (!p || p.land.travelling) return WATER;
    const u = p.land.under(x, y);
    return u.island >= 0 ? u : { rank: -1, island: p.names.close(x, y) };
  };
  const point = (u: Under, x: number, y: number) => {
    const p = parts.current;
    if (!p) return;
    p.names.hot = u;
    p.land.point(u.rank, u.island);
    props.current.onPoint(u, x, y);
  };

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest("button")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const [x, y] = spot(e);
      holds.current.set(e.pointerId, { x, y, t: e.timeStamp, vx: 0, vy: 0, button: e.button });
      press.current = {
        x,
        y,
        moved: holds.current.size > 1,
        turning: e.button === 2 || e.ctrlKey || e.shiftKey,
      };
      pinch.current = null;
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const l = parts.current?.land;
      if (!l) return;
      const [x, y] = spot(e);
      const h = holds.current.get(e.pointerId);
      if (!h) {
        if (e.pointerType === "touch") return;
        const name = (e.target as HTMLElement).closest<HTMLElement>("[data-island]");
        point(name ? { rank: -1, island: Number(name.dataset.island) } : under(x, y), x, y);
        return;
      }
      const p = press.current;
      if (!p.moved && Math.hypot(x - p.x, y - p.y) < 5) return;
      if (!p.moved) {
        p.moved = true;
        point(WATER, x, y);
      }
      const dt = Math.max(1, e.timeStamp - h.t) / 1000;
      const was: [number, number] = [h.x, h.y];
      h.vx = h.vx * 0.6 + ((x - h.x) / dt) * 0.4;
      h.vy = h.vy * 0.6 + ((y - h.y) / dt) * 0.4;
      h.x = x;
      h.y = y;
      h.t = e.timeStamp;
      if (holds.current.size >= 2) {
        const now = two();
        const before = pinch.current;
        if (now && before) {
          l.zoom(before.far / Math.max(1, now.far), now.x, now.y, "once");
          l.turn(
            Math.atan2(Math.sin(now.angle - before.angle), Math.cos(now.angle - before.angle)),
            (now.y - before.y) * 0.004,
          );
        }
        if (now) pinch.current = { far: now.far, angle: now.angle, y: now.y };
      } else if (p.turning) l.turn((was[0] - x) * 0.006, (y - was[1]) * 0.005);
      else l.drag(was[0], was[1], x, y);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const l = parts.current?.land;
      const h = holds.current.get(e.pointerId);
      holds.current.delete(e.pointerId);
      pinch.current = null;
      if (!l || !h) return;
      const p = press.current;
      if (!p.moved) {
        if (h.button === 0 && !l.travelling) props.current.onPick(under(h.x, h.y));
        return;
      }
      if (holds.current.size === 0 && !p.turning && e.timeStamp - h.t < 60) l.release(h.vx, h.vy);
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      holds.current.delete(e.pointerId);
      pinch.current = null;
    },
    onPointerLeave: (e: PointerEvent<HTMLElement>) => {
      if (!holds.current.has(e.pointerId)) point(WATER, 0, 0);
    },
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  };
}

/** Puts a land on a stage and lets it follow the page until the answer is called. */
function stand(
  el: HTMLElement,
  over: HTMLElement,
  press: Press,
  latest: RefObject<StageProps>,
  parts: RefObject<Parts | null>,
): () => void {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "absolute inset-0 block size-full";
  let next = 0;
  let landed = false;
  const run = (time: number) => {
    next = 0;
    if (land.frame(time)) wake();
  };
  const wake = () => {
    if (!next) next = requestAnimationFrame(run);
  };
  const lettering = new Lettering(over, (island) => latest.current.onPick({ rank: -1, island }));
  const land = new Land({
    press,
    calm: latest.current.calm,
    quality: press.soft ? 0 : 2,
    hooks: {
      wake,
      drawn: (d, drawing) => {
        const { bottom, right } = latest.current.insets;
        hang(canvas, drawing);
        lettering.draw(d, land.travelling, bottom, right);
        if (!canvas.isConnected) el.prepend(canvas);
        if (landed || !d.landed) return;
        landed = true;
        latest.current.onLand();
      },
      pixels: (width, height, most) => {
        const ratio = Math.min(window.devicePixelRatio || 1, most);
        return [Math.floor(width * ratio), Math.floor(height * ratio)];
      },
    },
  });
  const size = () => {
    const { width, height } = el.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    land.setSize(width, height, latest.current.insets);
    land.frame(performance.now(), 0);
  };
  land.setLook(latest.current.look);
  lettering.set(latest.current.marks);
  land.choose(latest.current.chosen);
  parts.current = { land, names: lettering };
  size();
  const watch = new ResizeObserver(size);
  watch.observe(el);
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const amount = Math.max(-140, Math.min(140, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
    land.zoom(
      Math.exp(amount * (e.ctrlKey ? 0.008 : 0.0022)),
      e.clientX - r.left,
      e.clientY - r.top,
    );
  };
  el.addEventListener("wheel", wheel, { passive: false });
  latest.current.onReady({
    lay: (place, shown, moves) => land.lay(place, shown, moves),
    show: (shown, seconds, even) => land.show(shown, seconds, even),
    home: () => land.home(),
    zoom: (f) => land.zoom(f),
    turn: (by) => land.turn(by, 0, "eased"),
    point: (u) => {
      lettering.hot = u;
      land.point(u.rank, u.island);
    },
    stats: land.stats,
    land,
  });
  return () => {
    cancelAnimationFrame(next);
    next = -1;
    watch.disconnect();
    el.removeEventListener("wheel", wheel);
    land.dispose();
    canvas.remove();
    over.replaceChildren();
    parts.current = null;
  };
}

/** The canvas the land is drawn on, made once, with its names over it. A drag moves, a right drag turns, the wheel and a pinch come closer, a press picks. */
export default function Stage(props: StageProps) {
  const latest = useRef(props);
  const parts = useRef<Parts | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const hands = useHands(parts, latest);
  useLayoutEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const el = box.current;
    const over = names.current;
    if (!el || !over) return;
    let gone = false;
    let stop = () => {};
    joinPress(() => latest.current.onLost()).then(
      ({ press, leave }) => {
        const end = gone ? () => {} : stand(el, over, press, latest, parts);
        stop = () => {
          end();
          leave();
        };
        if (gone) stop();
      },
      () => {
        if (!gone) latest.current.onLost();
      },
    );
    return () => {
      gone = true;
      stop();
    };
  }, []);

  const { look, marks, chosen, insets, calm } = props;
  useEffect(() => parts.current?.land.setLook(look), [look]);
  useEffect(() => {
    parts.current?.names.set(marks);
    parts.current?.land.wake();
  }, [marks]);
  useEffect(() => parts.current?.land.choose(chosen), [chosen, marks]);
  useEffect(() => {
    const el = box.current;
    if (el && parts.current) parts.current.land.setSize(el.clientWidth, el.clientHeight, insets);
  }, [insets]);
  useEffect(() => {
    if (parts.current) parts.current.land.travel.calm = calm;
  }, [calm]);

  return (
    <div
      ref={box}
      className="absolute inset-0 cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
      {...hands}
    >
      <div
        ref={names}
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />
    </div>
  );
}
