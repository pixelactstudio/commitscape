import { painted } from "../painted";
import { Painter, type Order, type Picture } from "./painter";
import type { PainterAsk, PainterTold } from "./painter.worker";

export type Drawing = ImageBitmap | HTMLCanvasElement;

/** Where lands are drawn: what they give it is kept, and a picture comes back when it is done. */
export type Press = {
  /** Whether the processor does the work of a graphics card here. */
  readonly soft: boolean;
  take: (order: Order) => void;
  draw: (picture: Picture, done: (drawing: Drawing) => void) => void;
  close: () => void;
};

const CLOSES_AFTER = 8000;

const lands = new Set<() => void>();
let open: Promise<Press> | null = null;
let closing: ReturnType<typeof setTimeout> | undefined;

function shut(press: Promise<Press> | null): void {
  if (!press || press !== open) return;
  open = null;
  clearTimeout(closing);
  press.then(
    (p) => p.close(),
    () => undefined,
  );
}

function lose(): void {
  const all = [...lands];
  lands.clear();
  shut(open);
  for (const lost of all) lost();
}

/** A press in a worker, so the page goes on answering while a land is drawn; the pictures come back in the order they were asked for. */
function far(): Promise<Press> {
  return new Promise((ready, fail) => {
    const worker = new Worker(new URL("./painter.worker.ts", import.meta.url), { type: "module" });
    const waiting: ((drawing: Drawing) => void)[] = [];
    const send = (ask: PainterAsk) => worker.postMessage(ask);
    let stands = false;
    const broken = () => {
      worker.terminate();
      if (stands) lose();
      else fail(new Error("No land can be drawn in a worker."));
    };
    worker.onerror = broken;
    worker.onmessage = ({ data }: MessageEvent<PainterTold>) => {
      if ("image" in data) waiting.shift()?.(data.image);
      else if ("lost" in data) broken();
      else {
        stands = true;
        ready({
          soft: data.soft,
          take: (order) => send({ order }),
          draw: (picture, done) => {
            waiting.push(done);
            send({ picture });
          },
          close: () => worker.terminate(),
        });
      }
    };
  });
}

/** A press on the page itself, for a browser that draws in three dimensions but not in a worker. */
function near(): Press {
  const canvas = document.createElement("canvas");
  const painter = new Painter(canvas);
  canvas.addEventListener("webglcontextlost", lose);
  return {
    soft: painter.soft,
    take: (order) => painter.take(order),
    draw: (picture, done) => {
      painter.draw(picture);
      done(canvas);
    },
    close: () => {
      canvas.removeEventListener("webglcontextlost", lose);
      painter.dispose();
    },
  };
}

const opened = async (): Promise<Press> => {
  await painted();
  return typeof OffscreenCanvas === "function" ? far().catch(near) : near();
};

/** The one press of a page, opened by the first land once the page is painted, and closed some seconds after the last one left. `lost` is called when it can draw no more; the answer leaves it. */
export async function joinPress(lost: () => void): Promise<{ press: Press; leave: () => void }> {
  clearTimeout(closing);
  lands.add(lost);
  const mine = (open ??= opened());
  const leave = () => {
    lands.delete(lost);
    if (lands.size === 0) closing = setTimeout(() => shut(mine), CLOSES_AFTER);
  };
  try {
    return { press: await mine, leave };
  } catch (e) {
    lands.delete(lost);
    if (open === mine) open = null;
    throw e;
  }
}

/** Puts a drawing on a canvas of the page. */
export function hang(canvas: HTMLCanvasElement, drawing: Drawing): void {
  if (canvas.width !== drawing.width) canvas.width = drawing.width;
  if (canvas.height !== drawing.height) canvas.height = drawing.height;
  if (drawing instanceof HTMLCanvasElement) canvas.getContext("2d")?.drawImage(drawing, 0, 0);
  else canvas.getContext("bitmaprenderer", { alpha: false })?.transferFromImageBitmap(drawing);
}

let last = 0;

/** A number no other thing on the press has. */
export const numbered = (): number => ++last;
