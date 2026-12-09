"use client";

import {
  EVIDENCE_COUNT_MAX,
  type EvidenceItem,
  type EvidenceVerdict,
  isEvidenceBundle,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileArchiveIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { rateEvidence } from "@/lib/form-actions";
import { mediaUrl } from "@/lib/media-url";

type AlbumProps = {
  token: string;
  /** Номер заявки — для имени скачанного архива. */
  submissionId: number;
  items: EvidenceItem[];
  initial: Record<string, EvidenceVerdict>;
  /** Сколько действий засчитано в ссылках и архивах. */
  initialCounts: Record<string, number>;
  canRate: boolean;
};

/**
 * Альбом доказательств (Д4): по одному файлу, 👍 засчитать / 👎 не засчитать. Каждый загруженный скрин
 * оценивается отдельно; ссылка (папка, альбом) или архив — целиком, с числом засчитанных действий.
 */
export function EvidenceAlbum(props: AlbumProps) {
  if (!props.items.length)
    return <p className="m-0 text-sm text-muted-foreground">В отчёте нет файлов и ссылок.</p>;
  return <Album {...props} />;
}

const archiveName = (id: number, n: number, key: string) =>
  `otchet-${id}-dokazatelstvo-${n}.${key.split(".").pop()}`;

function Album({ token, submissionId, items, initial, initialCounts, canRate }: AlbumProps) {
  const router = useRouter();
  const [ratings, setRatings] = useState(initial);
  const [counts, setCounts] = useState(initialCounts);
  const [index, setIndex] = useState(() => {
    const first = items.findIndex((i) => !initial[i.id]);
    return first < 0 ? 0 : first;
  });
  const [onlyUnrated, setOnlyUnrated] = useState(false);
  // Причина и число действий — свои у каждого пункта: перешли к другому — поля чистые.
  const [reasonDraft, setReasonDraft] = useState<{ id: string; text: string } | null>(null);
  const [countDraft, setCountDraft] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(0);
  // Оценки уходят на сервер по очереди, а на экране меняются сразу: сотни скринов не ждут ответа по одному.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const item = items[index]!;
  const current = ratings[item.id];
  const bundle = isEvidenceBundle(item.kind);
  const up = items.filter((i) => ratings[i.id] === "up").length;
  const down = items.filter((i) => ratings[i.id] === "down").length;
  const left = items.length - up - down;

  const reason = reasonDraft?.id === item.id ? reasonDraft.text : "";
  const setReason = (text: string) => setReasonDraft({ id: item.id, text });
  const countText = countDraft?.id === item.id ? countDraft.text : String(counts[item.id] ?? 1);
  const setCountText = (text: string) => setCountDraft({ id: item.id, text });

  // Следующие фото грузятся заранее: «Следующее» открывается без ожидания.
  useEffect(() => {
    for (const it of items.slice(index + 1, index + 4))
      if (it.kind === "photo") new Image().src = mediaUrl(it.src);
  }, [index, items]);

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  /** Шапка отчёта и кнопка «Одобрить» — с сервера: обновляем, когда оценки утихли или оценено всё. */
  const refreshSoon = (now: boolean) => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => void queue.current.then(() => router.refresh()), now ? 0 : 1500);
  };

  /** Следующее без оценки — дальше по альбому, а если там всё оценено, то с начала. */
  const nextUnrated = (from: number, rated: Record<string, EvidenceVerdict>) => {
    const order = items.map((_, n) => n);
    return [...order.slice(from + 1), ...order.slice(0, from)].find((n) => !rated[items[n]!.id]);
  };

  const rate = (verdict: EvidenceVerdict) => {
    if (!canRate) return;
    let count: number | undefined;
    if (bundle && verdict === "up") {
      count = Number(countText);
      if (!Number.isInteger(count) || count < 1 || count > EVIDENCE_COUNT_MAX) {
        setError(`Сколько действий засчитано — целое число от 1 до ${EVIDENCE_COUNT_MAX}.`);
        return;
      }
    }
    const sameCount = !bundle || verdict === "down" || (counts[item.id] ?? 1) === count;
    if (current === verdict && sameCount) return;
    setError(null);
    const id = item.id;
    const prevVerdict = current;
    const prevCount = counts[id];
    const why = current ? reason : "";
    setReasonDraft(null);
    const rated = { ...ratings, [id]: verdict };
    setRatings(rated);
    if (count !== undefined) setCounts((c) => ({ ...c, [id]: count }));
    if (!current) {
      const next = nextUnrated(index, rated);
      if (next !== undefined) setIndex(next);
      else document.getElementById("decision")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    setSaving((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        const r = await rateEvidence(token, id, verdict, why, count);
        if (!r.ok) throw new Error(r.message);
      } catch (e) {
        // Не сохранилось — вернуть прежнюю оценку этого пункта и показать почему.
        setRatings((x) => {
          const copy = { ...x };
          if (prevVerdict) copy[id] = prevVerdict;
          else delete copy[id];
          return copy;
        });
        setCounts((c) => {
          const copy = { ...c };
          if (prevCount === undefined) delete copy[id];
          else copy[id] = prevCount;
          return copy;
        });
        setError(
          `№${items.findIndex((i) => i.id === id) + 1}: ${e instanceof Error && e.message ? e.message : "оценка не сохранилась"}`,
        );
      } finally {
        setSaving((n) => n - 1);
      }
    });
    refreshSoon(items.every((i) => rated[i.id]));
  };

  /** Пункты, по которым листаем: все или только без оценки (текущий остаётся, пока на нём стоим). */
  const visible = useMemo(
    () => items.map((_, n) => n).filter((n) => !onlyUnrated || !ratings[items[n]!.id] || n === index),
    [items, onlyUnrated, ratings, index],
  );
  const go = (d: number) => {
    const pos = visible.indexOf(index);
    const to = visible[pos + d];
    if (to !== undefined) setIndex(to);
  };

  // Клавиши читают свежие значения через ref: обработчик ставится один раз.
  const keys = useRef<{ go: (d: number) => void; rate: (v: EvidenceVerdict) => void } | null>(null);
  useEffect(() => {
    keys.current = { go, rate };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const k = keys.current;
      if (!k) return;
      if (e.key === "ArrowLeft") k.go(-1);
      else if (e.key === "ArrowRight") k.go(1);
      else if (e.key === "1") k.rate("up");
      else if (e.key === "2") k.rate("down");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Группы по вопросам: у каждого — свои номера, сколько оценено.
  const groups = useMemo(() => {
    const out: { questionId: string; title: string; idx: number[] }[] = [];
    items.forEach((it, n) => {
      const g = out.at(-1);
      if (g?.questionId === it.questionId) g.idx.push(n);
      else out.push({ questionId: it.questionId, title: it.questionTitle, idx: [n] });
    });
    return out;
  }, [items]);
  const group = groups.find((g) => g.questionId === item.questionId)!;
  const visiblePos = visible.indexOf(index);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>
          {index + 1} из {items.length}
        </span>
        <span className="text-success">засчитано {up}</span>
        <span className="text-ems-foreground">не засчитано {down}</span>
        {left ? <span className="text-muted-foreground">без оценки {left}</span> : null}
        {saving ? <span className="text-xs text-muted-foreground">сохраняется…</span> : null}
        <span className="ml-auto text-xs text-muted-foreground max-md:hidden">
          Клавиши: ← → — листать{canRate ? ", 1 — засчитать, 2 — не засчитать" : ""}
        </span>
      </div>

      <div
        className={cn(
          "grid gap-2 rounded-lg border-2 bg-background p-3",
          current === "up" ? "border-success" : current === "down" ? "border-ems" : "border-border",
        )}
      >
        <span className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
          <span>{item.questionTitle}</span>
          <span className="font-mono">
            {group.idx.indexOf(index) + 1} / {group.idx.length} в вопросе
          </span>
        </span>
        <div className="grid min-h-64 place-items-center">
          {item.kind === "photo" ? (
            <a
              href={mediaUrl(item.src)}
              target="_blank"
              rel="noopener noreferrer"
              title="Открыть в полном размере"
              className="cursor-zoom-in"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- файл через /media */}
              <img
                key={item.id}
                src={mediaUrl(item.src)}
                alt={item.questionTitle}
                className="max-h-[70vh] max-w-full rounded-md"
              />
            </a>
          ) : item.kind === "video" ? (
            <video
              key={item.id}
              src={mediaUrl(item.src)}
              controls
              preload="metadata"
              className="max-h-[70vh] max-w-full rounded-md"
            />
          ) : item.kind === "archive" ? (
            <div className="grid justify-items-center gap-3 text-center">
              <FileArchiveIcon aria-hidden className="size-12 text-muted-foreground" strokeWidth={1.25} />
              <span className="text-sm text-muted-foreground">
                Архив: скачайте, проверьте все файлы и укажите, сколько действий засчитано.
              </span>
              <Button asChild variant="secondary">
                <a href={`${mediaUrl(item.src)}?download=${archiveName(submissionId, index + 1, item.src)}`}>
                  <DownloadIcon />
                  Скачать архив
                </a>
              </Button>
            </div>
          ) : (
            <div className="grid max-w-full justify-items-center gap-3 text-center">
              <a
                href={item.src}
                target="_blank"
                rel="noopener noreferrer"
                className="flex max-w-full items-center gap-2 rounded-md border bg-muted px-4 py-3 text-amber-300 no-underline"
              >
                <ExternalLinkIcon aria-hidden className="size-4 shrink-0" />
                <span className="truncate">{item.src}</span>
              </a>
              <span className="text-sm text-muted-foreground">
                Ссылка: откройте, проверьте всё по ней и укажите, сколько действий засчитано.
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Предыдущее"
          disabled={visiblePos <= 0}
          onClick={() => go(-1)}
        >
          <ChevronLeftIcon />
        </Button>
        {canRate ? (
          <>
            {bundle ? (
              <label className="flex items-center gap-2 text-sm">
                Действий
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={EVIDENCE_COUNT_MAX}
                  value={countText}
                  onChange={(e) => setCountText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      rate("up");
                    }
                  }}
                  className="h-9 w-20 rounded-md border border-input bg-muted px-2 font-mono text-sm text-foreground"
                />
              </label>
            ) : null}
            <Button
              variant={current === "up" ? "default" : "secondary"}
              onClick={() => rate("up")}
              className={cn(current === "up" && "bg-success text-ink-950 hover:bg-success/90")}
            >
              <ThumbsUpIcon />
              {bundle && current === "up" && Number(countText) !== (counts[item.id] ?? 1)
                ? "Сохранить число"
                : "Засчитать"}
            </Button>
            <Button variant={current === "down" ? "ems" : "secondary"} onClick={() => rate("down")}>
              <ThumbsDownIcon />
              Не засчитать
            </Button>
          </>
        ) : bundle && current === "up" ? (
          <span className="text-sm text-muted-foreground">Засчитано действий: {counts[item.id] ?? 1}</span>
        ) : null}
        <Button variant="ghost" disabled={visiblePos >= visible.length - 1} onClick={() => go(1)}>
          Следующее
          <ChevronRightIcon />
        </Button>
        <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={onlyUnrated}
            onChange={(e) => setOnlyUnrated(e.target.checked)}
            className="accent-primary"
          />
          Только без оценки
        </label>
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

      <div className="grid gap-3" aria-label="Все доказательства">
        {groups.map((g) => {
          const shown = g.idx.filter((n) => visible.includes(n));
          const rated = g.idx.filter((n) => ratings[items[n]!.id]).length;
          if (!shown.length) return null;
          return (
            <div key={g.questionId} className="grid gap-1.5">
              <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                <span className="text-foreground">{g.title}</span>
                <span className="font-mono">
                  оценено {rated} из {g.idx.length}
                </span>
              </span>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {shown.map((n) => {
                  const it = items[n]!;
                  const v = ratings[it.id];
                  return (
                    <li key={it.id}>
                      <button
                        type="button"
                        onClick={() => setIndex(n)}
                        aria-label={`${n + 1}: ${v === "up" ? "засчитано" : v === "down" ? "не засчитано" : "без оценки"}`}
                        aria-current={n === index ? "true" : undefined}
                        title={it.kind === "archive" ? "Архив" : it.kind === "link" ? "Ссылка" : undefined}
                        className={cn(
                          "grid h-8 min-w-8 place-items-center rounded-md border-2 px-1 font-mono text-xs",
                          v === "up"
                            ? "border-success text-success"
                            : v === "down"
                              ? "border-ems text-ems-foreground"
                              : "border-border text-muted-foreground",
                          isEvidenceBundle(it.kind) && "border-dashed",
                          n === index && "ring-2 ring-primary ring-offset-1 ring-offset-background",
                        )}
                      >
                        {n + 1}
                        {v === "up" && isEvidenceBundle(it.kind) && (counts[it.id] ?? 1) > 1
                          ? `×${counts[it.id]}`
                          : ""}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
