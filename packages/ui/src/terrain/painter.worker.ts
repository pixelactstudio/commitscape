import { Painter, type Order, type Picture } from "./painter";

export type PainterAsk = { order: Order } | { picture: Picture };

export type PainterTold = { soft: boolean } | { image: ImageBitmap } | { lost: true };

const scope = self as unknown as {
  postMessage(message: PainterTold, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<PainterAsk>) => void) | null;
};

const canvas = new OffscreenCanvas(1, 1);
const lost = () => scope.postMessage({ lost: true });
canvas.addEventListener("webglcontextlost", lost);

let painter: Painter | null = null;
try {
  painter = new Painter(canvas);
  scope.postMessage({ soft: painter.soft });
} catch {
  lost();
}

scope.onmessage = ({ origin, data }) => {
  if (!painter || (origin && origin !== self.location.origin)) return;
  try {
    if ("order" in data) return painter.take(data.order);
    painter.draw(data.picture);
    const image = canvas.transferToImageBitmap();
    scope.postMessage({ image }, [image]);
  } catch {
    painter = null;
    lost();
  }
};
