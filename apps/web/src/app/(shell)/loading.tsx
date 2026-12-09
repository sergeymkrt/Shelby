import { Skeleton } from "@shelby/ui/skeleton";
import { LoadingQuip } from "@/components/shell/easter-eggs";

/**
 * Пока сервер собирает страницу: шапка и меню остаются, вместо содержимого — заготовка заголовка и
 * карточек, чтобы клик отзывался сразу, а не через секунду.
 */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="grid gap-6">
      <span className="sr-only">Загрузка страницы…</span>
      <LoadingQuip />
      <div className="grid gap-3">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-7 w-[min(420px,80%)]" />
        <Skeleton className="h-4 w-[min(560px,95%)]" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid gap-3 rounded-lg border bg-muted p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-6 w-16" />
            <Skeleton className="h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="grid gap-2 rounded-xl border bg-card p-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-4" style={{ width: `${90 - i * 9}%` }} />
        ))}
      </div>
    </div>
  );
}
