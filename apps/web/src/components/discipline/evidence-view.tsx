import type { FormMediaAnswer } from "@shelby/core/site";
import { FilmIcon, LinkIcon } from "lucide-react";
import { mediaUrl } from "@/lib/media-url";

export function parseEvidence(json: string): FormMediaAnswer {
  try {
    const v = JSON.parse(json) as Partial<FormMediaAnswer>;
    return { files: Array.isArray(v.files) ? v.files : [], links: Array.isArray(v.links) ? v.links : [] };
  } catch {
    return { files: [], links: [] };
  }
}

/** Доказательства: фото превью, видео — значком, ссылки — списком. */
export function EvidenceView({ json, empty = "Доказательств нет." }: { json: string; empty?: string }) {
  const { files, links } = parseEvidence(json);
  if (!files.length && !links.length) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="grid gap-3">
      {files.length ? (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 p-0">
          {files.map((key) => (
            <li key={key} className="aspect-square overflow-hidden rounded-md border bg-muted">
              <a href={mediaUrl(key)} target="_blank" rel="noreferrer" className="block size-full">
                {/\.(mp4|webm|mov)$/.test(key) ? (
                  <span className="grid size-full place-items-center text-muted-foreground">
                    <FilmIcon className="size-6" strokeWidth={1.5} />
                  </span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={mediaUrl(key)} alt="" className="size-full object-cover" />
                )}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {links.length ? (
        <ul className="m-0 grid list-none gap-1 p-0">
          {links.map((l) => (
            <li key={l} className="flex items-center gap-2 text-sm">
              <LinkIcon className="size-4 shrink-0 text-muted-foreground" />
              <a href={l} target="_blank" rel="noreferrer" className="min-w-0 truncate">
                {l}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
