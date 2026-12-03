import type * as React from "react";
import { cn } from "../lib/utils";

/**
 * EmptyState (design-system/components/EmptyState): пусто, ошибка, «нет доступа».
 * Иконку передаёт страница (Lucide), действия — кнопки Button.
 */
export function EmptyState({
  icon,
  title,
  children,
  actions,
  tone = "default",
  className,
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  tone?: "default" | "error" | "denied";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid justify-items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center",
        className,
      )}
    >
      <div
        className={cn(
          "grid size-12 place-items-center rounded-lg bg-secondary text-muted-foreground [&_svg]:size-6",
          tone === "error" && "bg-ems-glow text-ems-foreground",
          tone === "denied" && "text-primary",
        )}
      >
        {icon}
      </div>
      <h2 className="mt-1 font-display text-lg font-semibold tracking-[-0.015em]">{title}</h2>
      {children ? <div className="max-w-[44ch] text-sm text-muted-foreground">{children}</div> : null}
      {actions ? <div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div> : null}
    </div>
  );
}
