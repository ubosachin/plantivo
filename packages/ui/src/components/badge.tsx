import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "../lib/cn.js";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        neutral: "border-[var(--plantivo-border)] bg-slate-100 text-[var(--plantivo-text-primary)]",
        primary: "border-transparent bg-[var(--plantivo-primary)] text-white",
        accent: "border-emerald-200 bg-emerald-50 text-emerald-800",
        success: "border-green-200 bg-green-50 text-[var(--plantivo-success)]",
        warning: "border-amber-200 bg-amber-50 text-[var(--plantivo-warning)]",
        danger: "border-red-200 bg-red-50 text-[var(--plantivo-danger)]",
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
