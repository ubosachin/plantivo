import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "../lib/cn.js";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        neutral:
          "border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated,theme(colors.slate.100))] text-[var(--plantivo-text-primary)]",
        primary: "border-transparent bg-[var(--plantivo-primary)] text-white",
        accent:
          "border-[var(--plantivo-accent)]/30 bg-[var(--plantivo-accent)]/10 text-[var(--plantivo-accent)]",
        success:
          "border-[var(--plantivo-success)]/30 bg-[var(--plantivo-success)]/10 text-[var(--plantivo-success)]",
        warning:
          "border-[var(--plantivo-warning)]/30 bg-[var(--plantivo-warning)]/10 text-[var(--plantivo-warning)]",
        danger:
          "border-[var(--plantivo-danger)]/30 bg-[var(--plantivo-danger)]/10 text-[var(--plantivo-danger)]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
