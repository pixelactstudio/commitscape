import { useEffect, useRef, useState } from "react";
import { cx, Skel } from "@commitscape/ui/sheet";
import { cardSrc } from "#/lib/markdown";
import type { CardChoice } from "./types";

/** A Card image that keeps the last one on view until the next has loaded, so changing its style never flashes. */
export function SteadyImage({
  src,
  alt,
  width,
  height,
  className,
  eager = false,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  eager?: boolean;
}) {
  const [shown, setShown] = useState(src);
  const [loaded, setLoaded] = useState(false);
  const wanted = useRef(src);
  useEffect(() => {
    if (src === shown) return;
    wanted.current = src;
    const img = new Image();
    img.onload = img.onerror = () => {
      if (wanted.current === src) setShown(src);
    };
    img.src = src;
  }, [src, shown]);
  return (
    <span
      className={cx("relative block", className)}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {!loaded && <Skel h={height} className="absolute inset-0 size-full rounded-xl" />}
      <img
        src={shown}
        alt={alt}
        width={width}
        height={height}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        onLoad={() => setLoaded(true)}
        ref={(el) => {
          if (el?.complete && el.naturalWidth > 0) setLoaded(true);
        }}
        className={cx(
          "relative block h-full w-full transition-opacity duration-(--duration-base)",
          loaded ? "opacity-100" : "opacity-0",
          src !== shown && "opacity-70",
        )}
      />
    </span>
  );
}

/** The chosen Card at its real size on a sunken stage, light or dark, scaled down only where the stage is narrower. */
export function Preview({
  choice,
  mode,
  query,
  className,
}: {
  choice: CardChoice;
  mode: "light" | "dark";
  query: string;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "grid min-h-[260px] place-items-center overflow-hidden rounded-[14px] bg-sunken p-4 sm:min-h-[420px] sm:p-8",
        className,
      )}
    >
      <div className="w-full" style={{ maxWidth: choice.width }}>
        <SteadyImage
          src={cardSrc(choice.url, "svg", mode, query)}
          alt={`${choice.alt}, ${mode}`}
          width={choice.width}
          height={choice.height}
          eager
          className="w-full"
          key={choice.id}
        />
      </div>
    </div>
  );
}
