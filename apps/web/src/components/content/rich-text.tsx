import { parseRich, type RichInline } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import type * as React from "react";

/** Текст с оформлением из блока ✎: разбирается в @shelby/core и рисуется элементами, без HTML из базы. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const nodes = parseRich(text);
  if (!nodes.length) return null;
  return (
    <div className={cn("grid gap-3 text-[15px] leading-relaxed text-pretty", className)}>
      {nodes.map((n, i) =>
        n.type === "p" ? (
          <p key={i} className="m-0 whitespace-pre-line">
            <Inline nodes={n.children} />
          </p>
        ) : (
          <ul key={i} className="m-0 grid list-disc gap-1.5 pl-5 marker:text-primary">
            {n.items.map((item, j) => (
              <li key={j}>
                <Inline nodes={item} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

const linkClass = "text-amber-300 underline decoration-amber-600 underline-offset-4 hover:decoration-current";

function Inline({ nodes }: { nodes: RichInline[] }): React.ReactNode {
  return nodes.map((n, i) => {
    switch (n.type) {
      case "text":
        return n.text;
      case "strong":
        return (
          <strong key={i} className="font-semibold text-foreground">
            <Inline nodes={n.children} />
          </strong>
        );
      case "em":
        return (
          <em key={i}>
            <Inline nodes={n.children} />
          </em>
        );
      case "link":
        return n.href.startsWith("/") ? (
          <Link key={i} href={n.href} className={linkClass}>
            <Inline nodes={n.children} />
          </Link>
        ) : (
          <a key={i} href={n.href} className={linkClass} target="_blank" rel="noopener noreferrer">
            <Inline nodes={n.children} />
          </a>
        );
    }
  });
}
