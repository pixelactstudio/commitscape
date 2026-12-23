import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ComponentType, Ref } from "react";
import { useLinkComponent } from "@astryxdesign/core/Link";

export type PressableProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  href?: string;
  download?: boolean | string | undefined;
  target?: string;
  rel?: string;
  ref?: Ref<HTMLElement>;
};

/** An anchor that uses the page's router for the Site's own addresses. */
export function A({
  href,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; ref?: Ref<HTMLAnchorElement> }) {
  const Component = useLinkComponent() as ComponentType<
    AnchorHTMLAttributes<HTMLAnchorElement> & { ref?: Ref<HTMLAnchorElement> }
  >;
  return <Component href={href} {...rest} />;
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
