import { useEffect, useRef, useState } from "react";
import { WaitMark } from "../ds/waiting";
import { cx } from "../ds/cx";

/** A picture that keeps the one on show until the next is drawn, so a changed setting never leaves a blank; a small spinner comes in its corner if the next takes long. */
export function SteadyImage({
  src,
  alt,
  width,
  height,
  className,
  lazy = false,
  deferred = false,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  lazy?: boolean;
  deferred?: boolean;
}) {
  const [shown, setShown] = useState(src);
  const [waiting, setWaiting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const here = useRef<HTMLSpanElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const near = useRef(true);
  useEffect(() => {
    const node = here.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(
      ([seen]) => {
        near.current = seen?.isIntersecting ?? true;
      },
      { rootMargin: "400px" },
    );
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (image.current?.complete && image.current.naturalWidth > 0) setLoaded(true);
  }, []);
  useEffect(() => {
    if (src === shown) return;
    if (!near.current) {
      setShown(src);
      return;
    }
    let live = true;
    setWaiting(true);
    const next = new Image();
    const done = () => {
      if (!live) return;
      setShown(src);
      setWaiting(false);
    };
    next.src = src;
    void next.decode().then(done, done);
    return () => {
      live = false;
    };
  }, [src, shown]);
  return (
    <span
      ref={here}
      className={cx("relative block bg-surface-sunken", className)}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <img
        ref={image}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        src={shown}
        alt={alt}
        width={width}
        height={height}
        loading={lazy || deferred ? "lazy" : undefined}
        decoding="async"
        className="block h-auto w-full"
      />
      <WaitMark
        waiting={waiting || (!loaded && !lazy)}
        label="Drawing the Card"
        className="absolute top-2 right-2"
      />
    </span>
  );
}
