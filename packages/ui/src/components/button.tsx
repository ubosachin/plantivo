import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "../lib/cn.js";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--plantivo-primary)] text-white hover:bg-[var(--plantivo-primary-hover)] shadow-xs",
        secondary:
          "border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] text-[var(--plantivo-text-primary)] hover:bg-[var(--plantivo-surface-elevated,theme(colors.slate.50))] shadow-xs",
        ghost:
          "text-[var(--plantivo-text-primary)] hover:bg-[var(--plantivo-surface-elevated,theme(colors.slate.100))]",
        danger: "bg-[var(--plantivo-danger)] text-white hover:bg-red-800 shadow-xs",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-9 px-4 text-sm",
        lg: "h-10 px-5 text-sm",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
    );
  },
);
Button.displayName = "Button";
