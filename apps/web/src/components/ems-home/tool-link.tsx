import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

const row =
  "group flex items-center gap-3 rounded-lg border bg-muted px-4 py-3 text-foreground no-underline hover:border-primary/50";

function Body({ label, hint }: { label: string; hint?: string }) {
  return (
    <>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-[15px] font-semibold">{label}</span>
        {hint ? <span className="text-sm text-muted-foreground">{hint}</span> : null}
      </span>

      <ArrowRightIcon
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground group-hover:text-primary"
      />
    </>
  );
}

/** Страница сайта в инструментах: постоянная ссылка. */
export function ToolPage({ href, label, hint }: { href: string; label: string; hint?: string }) {
  return (
    <Link href={href} className={row}>
      <Body label={label} hint={hint} />
    </Link>
  );
}
