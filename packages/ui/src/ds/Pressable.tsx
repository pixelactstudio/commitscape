import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from "react";
import { safeHref } from "./link";

export type PressableProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  href?: string;
  download?: boolean | string | undefined;
  target?: string;
  rel?: string;
  ref?: Ref<HTMLElement>;
};

/** An anchor that leads nowhere when following its address would run what it holds. */
export function A({
  href,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; ref?: Ref<HTMLAnchorElement> }) {
  return <a href={safeHref(href)} {...rest} />;
}

/** A link when it has an address, a button when it does not. */
export function Pressable({ href, type = "button", disabled, ref, ...rest }: PressableProps) {
  if (href !== undefined && !disabled)
    return (
      <A
        href={href}
        ref={ref as Ref<HTMLAnchorElement>}
        {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)}
      />
    );
  return <button type={type} disabled={disabled} ref={ref as Ref<HTMLButtonElement>} {...rest} />;
}
