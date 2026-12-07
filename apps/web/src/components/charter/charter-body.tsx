import { CHARTER_MARK_TITLE, type CharterMark, splitCharterBody } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import { RichText } from "@/components/content/rich-text";

const MARK: Record<CharterMark, { block: string; title: string }> = {
  note: { block: "border-primary bg-primary/10", title: "text-primary" },
  explain: { block: "border-info bg-info/10", title: "text-info" },
  except: { block: "border-destructive bg-destructive/10", title: "text-destructive" },
};

/** Текст статьи устава; примечания, пояснения и исключения — цветными блоками внутри статьи. */
export function CharterBody({ text, className }: { text: string; className?: string }) {
  return (
    <div className="grid min-w-0 gap-3">
      {splitCharterBody(text).map((p, i) =>
        p.mark ? (
          <div key={i} className={cn("grid gap-1 rounded-md border-l-4 px-4 py-3", MARK[p.mark].block)}>
            <span className={cn("text-sm font-semibold", MARK[p.mark].title)}>
              {CHARTER_MARK_TITLE[p.mark]}
            </span>
            <RichText text={p.text} className={className} />
          </div>
        ) : (
          <RichText key={i} text={p.text} className={className} />
        ),
      )}
    </div>
  );
}
