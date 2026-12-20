import type { ComponentType, ReactNode } from "react";
import { Check, ChevronRight, type LucideProps } from "lucide-react";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Tabs, TabsIndicator, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { EntityLink } from "../kit/link";
import type { Target } from "../to";
import { cx } from "./atoms";

type Icon = ComponentType<LucideProps>;

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "bg-inverse text-(--color-text-inverse) hover:opacity-90 [&_svg]:text-(--color-text-inverse)",
  secondary:
    "border border-rule-strong bg-canvas text-ink shadow-xs hover:bg-hover [&_svg]:text-ink-2",
  ghost: "text-ink-2 hover:bg-hover hover:text-ink [&_svg]:text-ink-2",
  danger:
    "border border-rule-strong bg-canvas text-presence-gone-ink shadow-xs hover:bg-presence-gone-bg [&_svg]:text-presence-gone-ink",
};

type ButtonProps = {
  children?: ReactNode;
  label?: string;
  icon?: Icon;
  trailing?: Icon;
  variant?: ButtonVariant;
  size?: "sm" | "md";
  href?: string;
  to?: Target;
  external?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  value?: ReactNode;
};

/** A button: ink for the one main action, outlined, ghost or danger for the rest; 32 high in the top bar and 26 in a section. */
export function Button({
  children,
  label,
  icon: IconC,
  trailing: Trailing,
  variant = "secondary",
  size = "md",
  href,
  to,
  external,
  onClick,
  disabled,
  type = "button",
  className,
  value,
}: ButtonProps) {
  const only = !children && !!IconC;
  const cls = cx(
    "plain-button press focus-ring inline-flex shrink-0 items-center justify-center whitespace-nowrap no-underline transition-colors duration-(--duration-instant) disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    size === "md" ? "h-8 gap-1.5 rounded-lg t-body-m" : "h-[26px] gap-1 rounded-md t-small-m",
    only ? (size === "md" ? "w-8" : "w-[26px]") : size === "md" ? "px-3" : "px-[9px]",
    VARIANT[variant],
    className,
  );
  const iconSize = size === "md" ? 16 : 14;
  const inner = (
    <>
      {IconC && <IconC size={iconSize} strokeWidth={1.75} aria-hidden />}
      {children}
      {value && <span className="font-normal text-ink-3">{value}</span>}
      {Trailing && <Trailing size={iconSize} strokeWidth={1.75} aria-hidden />}
    </>
  );
  if (to && !disabled)
    return (
      <EntityLink to={to} className={cls} title={only ? label : undefined}>
        {inner}
      </EntityLink>
    );
  if (href)
    return (
      <a
        href={disabled ? undefined : href}
        aria-disabled={disabled || undefined}
        aria-label={only ? label : undefined}
        title={only ? label : undefined}
        className={cls}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {inner}
      </a>
    );
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={only ? label : undefined}
      title={only ? label : undefined}
      className={cls}
    >
      {inner}
    </button>
  );
}

/** A quiet link under a list or beside a section head, with a chevron. */
export function MoreLink({
  href,
  children,
  onClick,
}: {
  href?: string;
  children: ReactNode;
  onClick?: () => void;
}) {
  const cls =
    "plain-button inline-flex items-center gap-1 t-small-m text-ink-2 no-underline hover:text-ink";
  const inner = (
    <>
      {children}
      <ChevronRight size={14} aria-hidden className="text-ink-3" />
    </>
  );
  return href ? (
    <a href={href} className={cls}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

export type SegmentOption<T extends string> = {
  value: T;
  label: ReactNode;
  count?: ReactNode;
  icon?: Icon;
  disabled?: boolean;
  title?: string;
};

/** A segmented control: the choices in a tight grey track, the chosen one raised; 32 high in the top bar, 26 in a section. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "sm",
  disabled,
  className,
}: {
  label: string;
  value: T | null;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}) {
  return (
    <SegmentedControl
      aria-label={label}
      value={value}
      onValueChange={(v) => v !== null && onChange(v as T)}
      disabled={disabled}
      className={cx(
        "relative isolate inline-flex shrink-0 items-center rounded-lg bg-hover p-0.5 data-disabled:opacity-60",
        size === "md" ? "h-8" : "h-[26px] rounded-[7px]",
        className,
      )}
    >
      <SegmentedControlIndicator className="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) -z-10 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-md bg-canvas shadow-raise transition-[left,width] duration-200 data-[activation-direction=none]:transition-none not-data-visible:hidden" />
      {options.map((o) => (
        <SegmentedControlItem
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          title={o.title}
          className={cx(
            "plain-button focus-ring inline-flex items-center gap-1.5 rounded-md font-medium whitespace-nowrap text-ink-2 transition-colors hover:text-ink data-checked:text-ink data-disabled:cursor-not-allowed data-disabled:opacity-50",
            size === "md"
              ? "h-7 px-[9px] text-[12.5px] leading-4"
              : "h-[22px] px-2 text-[12px] leading-4",
          )}
        >
          {o.icon && <o.icon size={14} strokeWidth={1.75} aria-hidden />}
          {o.label}
          {o.count !== undefined && (
            <span className="text-[11px] leading-[14px] text-ink-3 tabular-nums">{o.count}</span>
          )}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

/** Underlined tabs for the views of one subject; ink marks the chosen one. */
export function TabRow<T extends string>({
  label,
  value,
  tabs,
  onChange,
  className,
}: {
  label: string;
  value: T;
  tabs: readonly { value: T; label: ReactNode; count?: ReactNode }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Tabs value={value} onValueChange={(v) => v !== null && onChange(v as T)} className={className}>
      <TabsList aria-label={label} className="relative flex items-end gap-5 border-b border-rule">
        {tabs.map((t) => (
          <TabsTab
            key={t.value}
            value={t.value}
            className="plain-button focus-ring inline-flex h-9 items-center gap-1.5 t-body-m text-ink-3 transition-colors hover:text-ink data-selected:text-ink"
          >
            {t.label}
            {t.count !== undefined && (
              <span className="text-[11px] text-ink-3 tabular-nums">{t.count}</span>
            )}
          </TabsTab>
        ))}
        <TabsIndicator className="absolute bottom-[-1px] left-(--tabs-indicator-left) h-0.5 w-(--tabs-indicator-width) bg-ink transition-[left,width] duration-200 data-[activation-direction=none]:transition-none not-data-visible:hidden" />
      </TabsList>
    </Tabs>
  );
}

/** A switch for a setting that is on or off; ink when on. */
export function Toggle({
  label,
  checked,
  onChange,
  disabled,
  hideLabel = true,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 t-small text-ink-2">
      <Switch
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        disabled={disabled}
        aria-label={hideLabel ? label : undefined}
        className="plain-button focus-ring relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full bg-(--line-strong) p-0.5 transition-colors data-checked:bg-ink data-disabled:opacity-50"
      >
        <SwitchThumb className="block size-3.5 rounded-full bg-white shadow-xs transition-transform data-checked:translate-x-3.5" />
      </Switch>
      {!hideLabel && label}
    </label>
  );
}

/** A checkbox with its label. */
export function Tick({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 t-body text-ink">
      <Checkbox
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        disabled={disabled}
        className="plain-button focus-ring grid size-4 shrink-0 place-items-center rounded-[4px] border border-rule-strong bg-canvas data-checked:border-ink data-checked:bg-ink"
      >
        <CheckboxIndicator className="grid place-items-center text-(--color-text-inverse)">
          <Check size={12} strokeWidth={2.5} aria-hidden />
        </CheckboxIndicator>
      </Checkbox>
      {label}
    </label>
  );
}
