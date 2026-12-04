"use client";

import type { EvidenceItem, EvidenceVerdict } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { rateEvidence } from "@/lib/form-actions";
import { mediaUrl } from "@/lib/media-url";

/**
 * Альбом доказательств (Д4): по одному файлу, 👍 засчитать / 👎 не засчитать, «Следующее». Зелёная и
 * красная метка; свою оценку можно поменять — с причиной, она попадёт в историю.
 */
export function EvidenceAlbum({
  token,
  items,
  initial,
  canRate,
}: {
  token: string;
  items: EvidenceItem[];
  initial: Record<string, EvidenceVerdict>;
  canRate: boolean;
}) {
  const router = useRouter();
  const [ratings, setRatings] = useState(initial);
  const [index, setIndex] = useState(() => {
    const first = items.findIndex((i) => !initial[i.id]);
    return first < 0 ? 0 : first;
  });
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!items.length)
    return <p className="m-0 text-sm text-muted-foreground">В отчёте нет файлов и ссылок.</p>;

  const item = items[index]!;
  const current = ratings[item.id];
  const up = items.filter((i) => ratings[i.id] === "up").length;
  const down = items.filter((i) => ratings[i.id] === "down").length;
  const left = items.length - up - down;

  const rate = (verdict: EvidenceVerdict) => {
    if (current === verdict) return;
    setError(null);
    const prev = ratings;
    setRatings({ ...ratings, [item.id]: verdict });
    start(async () => {
      const r = await rateEvidence(token, item.id, verdict, current ? reason : "");
      if (!r.ok) {
        setRatings(prev);
        setError(r.message);
        return;
      }
      setReason("");
      const next = items.findIndex((i, n) => n > index && !ratings[i.id]);
      if (!current && next >= 0) setIndex(next);
      router.refresh();
    });
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>
          {index + 1} из {items.length}
        </span>
        <span className="text-success">засчитано {up}</span>
        <span className="text-ems-foreground">не засчитано {down}</span>
        {left ? <span className="text-muted-foreground">без оценки {left}</span> : null}
      </div>

      <div
        className={cn(
          "grid gap-2 rounded-lg border-2 bg-background p-3",
          current === "up" ? "border-success" : current === "down" ? "border-ems" : "border-border",
        )}
      >
        <span className="text-xs text-muted-foreground">{item.questionTitle}</span>
        <div className="grid min-h-64 place-items-center">
          {item.kind === "photo" ? (
            // eslint-disable-next-line @next/next/no-img-element -- файл через /media
            <img
              src={mediaUrl(item.src)}
              alt={item.questionTitle}
              className="max-h-[70vh] max-w-full rounded-md"
            />
          ) : item.kind === "video" ? (
            <video src={mediaUrl(item.src)} controls className="max-h-[70vh] max-w-full rounded-md" />
          ) : (
            <a
              href={item.src}
              target="_blank"
              rel="noopener noreferrer"
              className="flex max-w-full items-center gap-2 rounded-md border bg-muted px-4 py-3 text-amber-300 no-underline"
            >
              <ExternalLinkIcon aria-hidden className="size-4 shrink-0" />
              <span className="truncate">{item.src}</span>
            </a>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Предыдущее"
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
        >
          <ChevronLeftIcon />
        </Button>
        {canRate ? (
          <>
            <Button
              variant={current === "up" ? "default" : "secondary"}
              disabled={pending}
              onClick={() => rate("up")}
              className={cn(current === "up" && "bg-success text-ink-950 hover:bg-success/90")}
            >
              <ThumbsUpIcon />
              Засчитать
            </Button>
            <Button
              variant={current === "down" ? "ems" : "secondary"}
              disabled={pending}
              onClick={() => rate("down")}
            >
              <ThumbsDownIcon />
              Не засчитать
            </Button>
          </>
        ) : null}
        <Button variant="ghost" disabled={index === items.length - 1} onClick={() => setIndex(index + 1)}>
          Следующее
          <ChevronRightIcon />
        </Button>
      </div>
      {canRate && current ? (
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          placeholder="Почему меняете оценку (необязательно, попадёт в историю)"
          aria-label="Причина смены оценки"
          className="h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground"
        />
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-sm text-ems-foreground">
          {error}
        </p>
      ) : null}

      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Все доказательства">
        {items.map((it, n) => (
          <li key={it.id}>
            <button
              type="button"
              onClick={() => setIndex(n)}
              aria-label={`${n + 1}: ${ratings[it.id] === "up" ? "засчитано" : ratings[it.id] === "down" ? "не засчитано" : "без оценки"}`}
              aria-current={n === index ? "true" : undefined}
              className={cn(
                "grid size-8 place-items-center rounded-md border-2 font-mono text-xs",
                ratings[it.id] === "up"
                  ? "border-success text-success"
                  : ratings[it.id] === "down"
                    ? "border-ems text-ems-foreground"
                    : "border-border text-muted-foreground",
                n === index && "ring-2 ring-primary ring-offset-1 ring-offset-background",
              )}
            >
              {n + 1}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
