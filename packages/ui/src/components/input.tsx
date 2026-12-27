import * as React from "react";

import { cn } from "../lib/cn.js";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          "flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 py-1.5 text-sm text-[var(--plantivo-text-primary)] shadow-2xs transition-colors placeholder:text-[var(--plantivo-text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)] disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";
