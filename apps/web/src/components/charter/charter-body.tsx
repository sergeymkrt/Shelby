import { CHARTER_MARK_TITLE, type CharterMark, splitCharterBody } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import { ChevronRightIcon } from "lucide-react";
import { RichText } from "@/components/content/rich-text";

const MARK: Record<CharterMark, { block: string; title: string }> = {
  note: { block: "border-primary bg-primary/10", title: "text-primary" },
  explain: { block: "border-info bg-info/10", title: "text-info" },
  except: { block: "border-destructive bg-destructive/10", title: "text-destructive" },
};

/** Текст статьи устава; примечания, пояснения и исключения — цветными блоками внутри статьи, их можно свернуть. */
export function CharterBody({ text, className }: { text: string; className?: string }) {
  return (
    <div className="grid min-w-0 gap-3">
      {splitCharterBody(text).map((p, i) =>
        p.mark ? (
          <details
            key={i}
            open
            data-charter-mark
            className={cn("group/mark rounded-md border-l-4 px-4 py-3", MARK[p.mark].block)}
          >
            <summary
              className={cn(
                "flex cursor-pointer list-none items-center gap-1.5 text-sm font-semibold [&::-webkit-details-marker]:hidden",
                MARK[p.mark].title,
              )}
            >
              {CHARTER_MARK_TITLE[p.mark]}
              <ChevronRightIcon
                aria-hidden
                className="size-4 transition-transform duration-160 group-open/mark:rotate-90"
              />
            </summary>
            <div className="pt-1">
              <RichText text={p.text} className={className} />
            </div>
          </details>
        ) : (
          <RichText key={i} text={p.text} className={className} />
        ),
      )}
    </div>
  );
}
