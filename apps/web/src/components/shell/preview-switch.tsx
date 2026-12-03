"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@shelby/ui/dropdown-menu";
import { EyeIcon } from "lucide-react";
import { useTransition } from "react";
import { PREVIEW_ROLES, type PreviewRole } from "@/lib/preview";
import { setPreviewRole } from "@/lib/preview-actions";

/** Локальный просмотр глазами роли (только `next dev`, до входа через Discord). */
export function PreviewSwitch({ role }: { role: PreviewRole }) {
  const [pending, startTransition] = useTransition();
  const current = PREVIEW_ROLES.find((r) => r.id === role)!;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="fixed right-4 bottom-4 z-50 inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border bg-popover px-3 text-xs font-medium text-muted-foreground shadow-pop hover:text-foreground data-[pending=true]:opacity-60"
        data-pending={pending}
      >
        <EyeIcon className="size-4" strokeWidth={1.75} />
        Просмотр: <span className="text-foreground">{current.label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top">
        <DropdownMenuLabel>Смотреть как (только локально)</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={role} onValueChange={(v) => startTransition(() => setPreviewRole(v))}>
          {PREVIEW_ROLES.map((r) => (
            <DropdownMenuRadioItem key={r.id} value={r.id}>
              {r.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
