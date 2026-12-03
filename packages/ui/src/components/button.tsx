import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";
import { cn } from "../lib/utils";

/** Button: варианты shadcn/ui + свой `ems` (design-system/components/Button). */
export const buttonVariants = cva(
  [
    "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-transparent",
    "font-sans font-medium leading-none no-underline cursor-pointer select-none",
    "transition-[background-color,box-shadow,color,transform] duration-160 ease-shelby active:translate-y-px",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-amber-300 hover:shadow-glow-amber",
        secondary: "bg-secondary text-secondary-foreground hover:bg-ink-700",
        outline: "border-input bg-transparent text-foreground hover:bg-accent",
        ghost: "bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        destructive:
          "bg-destructive text-destructive-foreground hover:border-ems hover:bg-oxblood-900 hover:shadow-[0_10px_30px_-10px_var(--ems-glow)]",
        ems: "bg-ems text-destructive-foreground hover:border-ems hover:bg-oxblood-900 hover:shadow-[0_10px_30px_-10px_var(--ems-glow)]",
        link: "h-auto p-0 text-amber-300 underline decoration-amber-600 underline-offset-4 hover:decoration-current active:translate-y-0",
      },
      size: {
        default: "h-10 px-5 text-[15px]",
        sm: "h-8 rounded-sm px-3 text-sm",
        lg: "h-12 px-6 text-base",
        icon: "size-10 p-0 [&_svg]:size-5",
        "icon-sm": "size-8 p-0",
      },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0" }],
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends React.ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  /** Отдать стили дочернему элементу (ссылке), как `asChild` в shadcn/ui. */
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
