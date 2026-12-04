import { parseKbBody } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import { PlayCircleIcon } from "lucide-react";
import { mediaUrl } from "@/lib/media-url";
import { RichText } from "@/components/content/rich-text";

/** Текст статьи базы знаний: заголовки, абзацы и списки, картинки сайта, видео (YouTube — встроенным). */
export function KbBody({ body, className }: { body: string; className?: string }) {
  const blocks = parseKbBody(body);
  if (!blocks.length) return <p className="m-0 text-sm text-muted-foreground">Текста пока нет.</p>;
  return (
    <div className={cn("grid gap-4", className)}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading":
            return (
              <h2
                key={i}
                id={b.id}
                className="m-0 mt-2 scroll-mt-24 font-display text-xl font-semibold tracking-[-0.02em]"
              >
                {b.text}
              </h2>
            );
          case "rich":
            return <RichText key={i} text={b.text} />;
          case "image":
            return (
              <figure key={i} className="m-0 grid gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- картинка через /media */}
                <img
                  src={mediaUrl(b.key)}
                  alt={b.caption}
                  className="w-full rounded-lg border"
                  loading="lazy"
                />
                {b.caption ? (
                  <figcaption className="text-sm text-muted-foreground">{b.caption}</figcaption>
                ) : null}
              </figure>
            );
          case "video":
            return (
              <figure key={i} className="m-0 grid gap-2">
                {b.embed ? (
                  <iframe
                    src={b.embed}
                    title={b.caption || "Видео"}
                    className="aspect-video w-full rounded-lg border"
                    allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    loading="lazy"
                  />
                ) : (
                  <a
                    href={b.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-lg border bg-muted px-4 py-3 text-foreground no-underline hover:border-primary/50"
                  >
                    <PlayCircleIcon aria-hidden className="size-6 shrink-0 text-primary" />
                    <span className="min-w-0 truncate">{b.caption || b.url}</span>
                  </a>
                )}
                {b.caption && b.embed ? (
                  <figcaption className="text-sm text-muted-foreground">{b.caption}</figcaption>
                ) : null}
              </figure>
            );
        }
      })}
    </div>
  );
}

/** Оглавление по заголовкам `##`: если их хотя бы два. */
export function KbToc({ body }: { body: string }) {
  const heads = parseKbBody(body).filter((b) => b.type === "heading");
  if (heads.length < 2) return null;
  return (
    <nav aria-label="Содержание" className="grid gap-1 text-sm">
      <span className="overline text-[11px] text-muted-foreground">Содержание</span>
      {heads.map((h) => (
        <a key={h.id} href={`#${h.id}`} className="text-muted-foreground no-underline hover:text-foreground">
          {h.text}
        </a>
      ))}
    </nav>
  );
}
