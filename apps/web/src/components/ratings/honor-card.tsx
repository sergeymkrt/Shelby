import { Avatar } from "@shelby/ui/avatar";
import type { EmsHonorRow } from "@shelby/db/site";
import { formatMskDay } from "@/lib/format";
import { initialsOf } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";

/** Карточка победителя недели: фото (или аватар Discord), имя, Static, отдел, неделя, за что. */
export function HonorCard({
  h,
  avatarUrl,
  weekStart,
  compact = false,
}: {
  h: EmsHonorRow;
  avatarUrl: string | null;
  weekStart: Date;
  compact?: boolean;
}) {
  return (
    <article className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-center gap-3">
        {h.photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- подписанная ссылка бакета
          <img
            src={`/media/${h.photo}`}
            alt=""
            className={`${compact ? "size-12" : "size-16"} shrink-0 rounded-full border object-cover`}
          />
        ) : (
          <Avatar
            src={avatarUrl}
            initials={initialsOf(h.userName)}
            className={compact ? "size-12" : "size-16"}
          />
        )}
        <div className="grid gap-0.5">
          <span className="text-xs font-medium tracking-wide text-amber-300 uppercase">
            {h.department} · неделя с {formatMskDay(weekStart)}
          </span>
          <span className="text-[15px] font-semibold">{h.userName}</span>
          {h.staticId ? <span className="font-mono text-xs text-muted-foreground">{h.staticId}</span> : null}
        </div>
      </div>
      <RichText text={h.description} className="text-sm" />
    </article>
  );
}
