"use client";

import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useState, useTransition } from "react";
import { type LicenseResult, renewLicense, revokeLicense } from "@/lib/license-actions";

/** Продлить (старший состав) и отозвать (руководство, с причиной). */
export function LicenseActions({
  id,
  term,
  renew,
  revoke,
}: {
  id: number;
  term: number;
  renew: boolean;
  revoke: boolean;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<LicenseResult | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [reason, setReason] = useState("");
  const run = (fn: () => Promise<LicenseResult>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) setRevoking(false);
    });

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {renew ? (
          <Button variant="secondary" disabled={pending} onClick={() => run(() => renewLicense(id))}>
            Продлить на {term} дн.
          </Button>
        ) : null}
        {revoke && !revoking ? (
          <Button variant="ghost" className="text-destructive" onClick={() => setRevoking(true)}>
            Отозвать
          </Button>
        ) : null}
      </div>
      {revoking ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => revokeLicense(id, reason));
          }}
        >
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            required
            placeholder="Причина отзыва"
            aria-label="Причина отзыва"
            className="h-9 min-w-[240px] flex-1 rounded-md border border-input bg-muted px-3 text-[15px] text-foreground"
          />
          <Button type="submit" size="sm" variant="destructive" disabled={pending || !reason.trim()}>
            Отозвать лицензию
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRevoking(false)}>
            Отмена
          </Button>
        </form>
      ) : null}
      {result ? (
        <p role="status" className={cn("m-0 text-sm", result.ok ? "text-foreground" : "text-destructive")}>
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
