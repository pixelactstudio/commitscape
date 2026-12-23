import type { AnchorHTMLAttributes, ComponentType, Ref } from "react";
import { useLinkComponent } from "@astryxdesign/core/Link";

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
