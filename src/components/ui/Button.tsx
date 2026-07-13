import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Spinner } from "./Spinner";

type Variant = "primary" | "secondary" | "dark" | "success" | "danger";
type Size = "md" | "sm";

/**
 * The signature treatment is the *hard* offset shadow on primary/success buttons
 * (`0 2px 0 <darker>`) rather than a blur — it is what defines the look.
 */
const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent text-white shadow-[0_2px_0_var(--color-accent-dark)] disabled:bg-[#D69B84] disabled:cursor-default",
  secondary: "bg-muted-surface text-subtle disabled:opacity-70 disabled:cursor-default",
  dark: "bg-ink text-white disabled:cursor-default disabled:opacity-80",
  success:
    "bg-success text-white shadow-[0_2px_0_var(--color-success-dark)] disabled:opacity-70 disabled:cursor-default",
  danger: "bg-transparent text-over border border-danger-line",
};

const SIZES: Record<Size, string> = {
  md: "px-[22px] py-3 text-[15px] rounded-btn",
  sm: "px-[18px] py-[11px] text-sm rounded-[11px]",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Shows a spinner and disables the button. The label should already read as busy. */
  busy?: boolean;
  children: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  busy = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const spinnerTone = variant === "secondary" || variant === "danger" ? "onLight" : "onAccent";

  return (
    <button
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex cursor-pointer items-center justify-center gap-[7px] border-none font-semibold ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
    >
      {busy && <Spinner size={size === "sm" ? 13 : 14} tone={spinnerTone} />}
      {children}
    </button>
  );
}
