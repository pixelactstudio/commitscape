import type { Drawn } from "./land";

/** A name on the land. An island's lies on the water under its coast; a file's stands over its column. */
export type Mark = {
  key: string;
  name: string;
  detail: string | null;
  weight: number;
  /** A colour of the design for the detail, where it says something the reader must see. */
  tone?: string;
  quiet?: boolean;
  chosen?: boolean;
} & (
  | { island: number; hull: readonly (readonly [number, number])[] }
  | { rank: number; x: number; z: number }
);

export type Box = [left: number, top: number, right: number, bottom: number];

/** How a name is written: with its detail, alone and smaller, or cut. */
export type NameForm = "full" | "short" | "cut";

/** The name of an island that asks for a place: where the island ends on the stage and how large the name is in each form. */
export type NameAsk = {
  key: string;
  left: number;
  right: number;
  y: number;
  first: boolean;
  weight: number;
  letters: number;
  full: readonly [number, number];
  short: readonly [number, number];
  was: NameForm | null;
};

export type NamePlace = { form: NameForm; x: number; y: number; width: number };

/** Finds the places of the names of islands, beside what is taken already. */
export type Fit = (
  asks: readonly NameAsk[],
  taken: readonly Box[],
  drawn: Drawn,
) => Map<string, NamePlace>;

type Sign = {
  el: HTMLElement;
  name: Text;
  detail: HTMLSpanElement;
  size: [number, number] | null;
  short: [number, number] | null;
  form: NameForm;
  at: [number, number] | null;
  shown: boolean;
};

const ISLAND =
  "absolute top-0 left-0 flex cursor-pointer items-baseline gap-1.5 rounded-sm border-0 px-1.5 py-px whitespace-nowrap type-body-14-medium text-primary bg-surface-sheet/92 opacity-0 max-sm:gap-1 max-sm:px-1 max-sm:type-label-12-medium transition-opacity duration-200 data-shown:pointer-events-auto data-shown:opacity-100 data-quiet:text-secondary data-hot:bg-action-fill data-hot:text-inverse data-small:block data-small:overflow-hidden data-small:px-1 data-small:text-ellipsis data-small:type-label-12-medium";
const FILE =
  "pointer-events-none absolute top-0 left-0 rounded-sm px-1 whitespace-nowrap type-label-12-medium text-primary bg-surface-sheet/92 opacity-0 transition-opacity duration-200 data-shown:opacity-100 data-chosen:bg-action-fill data-chosen:text-inverse data-hot:bg-action-fill data-hot:text-inverse";
const UNDER = 3;
const SHORE = 0.62;
const OVER = 5;
const COMES = 7;
const GOES = 1;
const FILE_FROM = 19;
const TOUCH = 48;
const NARROW = 640;
const ROOM = 0.55;
const EDGE = 4;

const meets = (a: Box, b: Box, gap: number) =>
  a[0] < b[2] + gap && a[2] > b[0] - gap && a[1] < b[3] + gap && a[3] > b[1] - gap;

/** The names over a land. Each keeps its element and its place on the ground for as long as it is asked for, and comes and goes by fading. */
export class Lettering {
  private readonly box: HTMLElement;
  private readonly press: (island: number) => void;
  private readonly fit: Fit | null;
  private readonly signs = new Map<string, Sign>();
  private marks: readonly Mark[] = [];
  private spans = new Map<number, Box>();
  hot: { island: number; rank: number } = { island: -1, rank: -1 };

  constructor(box: HTMLElement, press: (island: number) => void, fit: Fit | null = null) {
    this.box = box;
    this.press = press;
    this.fit = fit;
  }

  set(marks: readonly Mark[]): void {
    this.marks = marks;
    const keep = new Set(marks.map((m) => m.key));
    for (const [key, s] of this.signs)
      if (!keep.has(key)) {
        this.signs.delete(key);
        this.see(s, false);
        setTimeout(() => s.el.remove(), 200);
      }
    for (const m of marks) {
      const s = this.signs.get(m.key) ?? this.sign(m);
      const detail = m.detail ?? "";
      if (s.name.data !== m.name || s.detail.textContent !== detail) {
        if (s.name.data !== m.name || s.detail.textContent?.length !== detail.length)
          s.size = s.short = null;
        s.name.data = m.name;
        s.detail.textContent = detail;
      }
      s.detail.toggleAttribute("data-toned", !!m.tone);
      s.detail.style.setProperty("--tone", m.tone ? `var(--${m.tone})` : "inherit");
      if ("island" in m) s.el.dataset.island = String(m.island);
      s.el.toggleAttribute("data-quiet", !!m.quiet);
      s.el.toggleAttribute("data-chosen", !!m.chosen);
    }
  }

  private sign(m: Mark): Sign {
    const land = "island" in m;
    const el = document.createElement(land ? "button" : "span");
    el.className = land ? ISLAND : FILE;
    const name = document.createTextNode(m.name);
    const detail = document.createElement("span");
    detail.className =
      "type-label-12 tabular-nums opacity-75 empty:hidden data-toned:text-(--tone) data-toned:opacity-100 in-data-hot:text-inherit! in-data-small:hidden";
    el.append(name, detail);
    if (land && el instanceof HTMLButtonElement) {
      el.type = "button";
      el.tabIndex = -1;
      el.addEventListener("click", () => this.press(Number(el.dataset.island)));
    }
    this.box.append(el);
    const s: Sign = {
      el,
      name,
      detail,
      size: null,
      short: null,
      form: "full",
      at: null,
      shown: false,
    };
    this.signs.set(m.key, s);
    return s;
  }

  private see(s: Sign, shown: boolean): void {
    if (s.shown === shown) return;
    s.shown = shown;
    s.el.toggleAttribute("data-shown", shown);
  }

  private wear(s: Sign, form: NameForm, width = 0): void {
    s.form = form;
    s.el.toggleAttribute("data-small", form !== "full");
    s.el.style.maxWidth = form === "cut" ? `${width.toFixed(1)}px` : "";
  }

  /** Reads how large the names are in full and alone, all of them at once. */
  private measure(): void {
    const unread = [...this.signs.values()].filter((s) => !s.short);
    const worn = unread.map((s) => s.form);
    const sizes = (form: NameForm) => {
      for (const s of unread) this.wear(s, form);
      return unread.map((s): [number, number] => [s.el.offsetWidth, s.el.offsetHeight]);
    };
    const full = sizes("full");
    const short = sizes("short");
    unread.forEach((s, i) => {
      s.size = full[i]!;
      s.short = short[i]!;
      this.wear(s, worn[i] === "full" ? "full" : "short");
    });
  }

  /** The island whose small shape on the stage lies around a point, for a finger or a pointer that just misses it. */
  close(x: number, y: number): number {
    let best = -1;
    let least = Infinity;
    for (const [island, b] of this.spans) {
      const w = b[2] - b[0];
      const h = b[3] - b[1];
      if (w > TOUCH * 1.6 || h > TOUCH * 1.6) continue;
      const cx = (b[0] + b[2]) / 2;
      const cy = (b[1] + b[3]) / 2;
      const far = Math.hypot(x - cx, y - cy);
      if (far < Math.max(TOUCH / 2, Math.max(w, h) * 0.6) && far < least) {
        least = far;
        best = island;
      }
    }
    return best;
  }

  /** Lays the names over a frame. While the land turns into another one there are none. */
  draw(d: Drawn, hidden: boolean, foot: number, right: number): void {
    this.box.dataset.cam = `${d.cam.x.toFixed(1)} ${d.cam.z.toFixed(1)} ${d.cam.dist.toFixed(1)}`;
    this.box.toggleAttribute("data-resting", d.resting);
    const width = d.width - right;
    const bottom = d.height - foot;
    const placed: Box[] = [];
    this.spans = new Map();
    const a = d.at(d.cam.x, 0, d.cam.z);
    const b = d.at(d.cam.x + Math.cos(d.cam.az), 0, d.cam.z - Math.sin(d.cam.az));
    const pixels = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const asks: NameAsk[] = [];
    if (this.fit) this.measure();
    const rows: { m: Mark; s: Sign; x: number; y: number; weight: number; hot: boolean }[] = [];
    for (const m of this.marks) {
      const s = this.signs.get(m.key);
      if (!s) continue;
      const size = (s.size ??= [s.el.offsetWidth, s.el.offsetHeight]);
      let x = 0;
      let y = 0;
      let hot = false;
      let seen = !hidden;
      if ("island" in m) {
        hot = this.hot.island === m.island && this.hot.rank < 0;
        let x0 = Infinity;
        let x1 = -Infinity;
        let y0 = Infinity;
        let y1 = -Infinity;
        for (const [hx, hz] of m.hull) {
          const p = d.at(hx, 0, hz);
          if (p[2] <= 0) seen = false;
          x0 = Math.min(x0, p[0]);
          x1 = Math.max(x1, p[0]);
          y0 = Math.min(y0, p[1]);
          y1 = Math.max(y1, p[1]);
        }
        this.spans.set(m.island, [x0, y0, x1, y1]);
        const ahead = seen;
        seen &&=
          d.standing(m.island) &&
          (!!this.fit || d.width >= NARROW || hot || x1 - x0 > size[0] * ROOM);
        x = (x0 + x1) / 2 - size[0] / 2;
        y = y1 + UNDER + pixels * SHORE;
        if (x0 + x1 > 0 && x0 + x1 < width * 2)
          x = Math.max(EDGE, Math.min(width - size[0] - EDGE, x));
        const inside = x0 < width / 2 && x1 > width / 2 && y0 < bottom / 2 && y1 > bottom / 2;
        if (inside) y = Math.min(bottom - size[1] - 8, y);
        if (this.fit && ahead)
          asks.push({
            key: m.key,
            left: x0,
            right: x1,
            y,
            first: !!m.tone,
            weight: m.weight,
            letters: m.name.length,
            full: size,
            short: s.short ?? size,
            was: s.shown ? s.form : null,
          });
      } else {
        const p = d.at(m.x, Math.max(0, d.heightOf(m.rank)), m.z);
        hot = this.hot.rank === m.rank;
        seen &&= p[2] > 0 && (pixels >= FILE_FROM || hot || !!m.chosen) && d.heightOf(m.rank) > 0;
        x = p[0] - size[0] / 2;
        y = p[1] - size[1] - OVER - pixels * 0.45;
      }
      if (!this.fit || !("island" in m) || hot)
        seen &&=
          x > -size[0] * 0.3 && x + size[0] * 0.7 < d.width && y > 0 && y + size[1] < d.height;
      if (!seen) {
        this.see(s, false);
        continue;
      }
      rows.push({ m, s, x, y, hot, weight: (hot ? 1e9 : 0) + (m.chosen ? 1e8 : 0) + m.weight });
    }
    rows.sort((p, q) => q.weight - p.weight);
    const pins = rows.flatMap(({ m, s, x, y }): Box[] =>
      "island" in m ? [] : [[x, y, x + s.size![0], y + s.size![1]]],
    );
    const places = this.fit?.(asks, pins, d);
    for (const row of rows) {
      const { m, s, hot } = row;
      let { x, y } = row;
      let [w, h] = s.size as [number, number];
      const fits = places && "island" in m;
      if (fits) {
        const place = places.get(m.key);
        if (!place && !hot) {
          this.see(s, false);
          continue;
        }
        if (place && (!hot || place.form === "full")) {
          ({ x, y } = place);
          if (place.form !== "full") [w, h] = [place.width, s.short![1]];
          this.wear(s, place.form, place.width);
        } else this.wear(s, "full");
      }
      const box: Box = [x, y, x + w, y + h];
      const free = !placed.some((o) => meets(box, o, fits || s.shown ? GOES : COMES));
      s.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      s.el.style.zIndex = hot || m.chosen ? "2" : "";
      s.el.toggleAttribute("data-hot", hot);
      this.see(s, free);
      if (free) placed.push(box);
    }
  }
}
