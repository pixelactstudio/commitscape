import { useLayoutEffect, useRef, useState } from "react";
import { cx } from "./cx";

const avatarUrl = (login: string, size: number) =>
  `https://github.com/${encodeURIComponent(login)}.png?size=${size * 2}`;

const letters = (name: string) => {
  const words = name
    .replace(/^@/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : (words[0]?.[1] ?? "");
  return `${first}${last}`.toUpperCase();
};

export type AvatarProps = {
  login: string | null | undefined;
  name: string;
  size?: number;
  className?: string;
};

/** A person's GitHub picture, or two letters of their name until the picture has loaded. The name is said by what stands beside it. */
export function Avatar({ login, name, size = 24, className }: AvatarProps) {
  const [broken, setBroken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const image = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const img = image.current;
    if (!img || !img.complete) return;
    if (img.naturalWidth === 0) setBroken(login ?? null);
    else setLoaded(login ?? null);
  }, [login]);
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className={cx(
        "grid shrink-0 place-items-center overflow-hidden rounded-full bg-data-track text-primary select-none",
        size >= 32 ? "type-label-14-medium" : "type-label-12-medium",
        className,
      )}
    >
      <span
        data-letters={letters(name)}
        className="col-start-1 row-start-1 before:content-[attr(data-letters)]"
      />
      {login && broken !== login && (
        <img
          ref={image}
          src={avatarUrl(login, size)}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(login)}
          onError={() => setBroken(login)}
          className={cx(
            "col-start-1 row-start-1 size-full object-cover",
            loaded === login ? "bg-data-track" : "opacity-0",
          )}
        />
      )}
    </span>
  );
}
