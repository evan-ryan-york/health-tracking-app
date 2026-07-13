"use client";

import { useId } from "react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

const CONTROL =
  "w-full rounded-field border-[1.5px] border-line bg-input px-3 py-2.5 text-[15px] text-ink";

export function Label({
  htmlFor,
  children,
  className = "",
}: {
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={`mb-1.5 block text-[13px] font-semibold text-subtle ${className}`}
    >
      {children}
    </label>
  );
}

/**
 * A labelled input. Every control gets a real <label for>, and any error is wired
 * to it with aria-describedby (PRD §22).
 */
// `className` styles the wrapper; `inputClassName` styles the control itself.
export function Field({
  label,
  error,
  hint,
  className = "",
  inputClassName = "",
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  inputClassName?: string;
}) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className={className}>
      <Label htmlFor={id}>{label}</Label>
      <input
        {...rest}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={`${CONTROL} ${inputClassName}`}
      />
      {hint}
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-[13px] text-error-text">
          {error}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  label,
  className = "",
  inputClassName = "",
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: ReactNode;
  inputClassName?: string;
}) {
  const id = useId();

  return (
    <div className={className}>
      <Label htmlFor={id}>{label}</Label>
      <select {...rest} id={id} className={`${CONTROL} ${inputClassName}`}>
        {children}
      </select>
    </div>
  );
}
