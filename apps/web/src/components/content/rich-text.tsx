import { formatRichTime, parseInline, parseRich, type RichInline, type RichNode } from "@shelby/core/site";
import { cn } from "@shelby/ui/utils";
import Link from "next/link";
import type * as React from "react";
import { Mention, Spoiler } from "./rich-client";

/**
 * Текст с разметкой Discord: разбирается в @shelby/core и рисуется элементами, без HTML из базы.
 * Любой многострочный текст, который пишут люди, показывать им.
 */
export function RichText({ text, className }: { text: string; className?: string }) {
  const nodes = parseRich(text);
  if (!nodes.length) return null;
  return (
    <div className={cn("grid min-w-0 gap-3 text-[15px] leading-relaxed break-words text-pretty", className)}>
      <Blocks nodes={nodes} />
    </div>
  );
}

/** Одна строка с разметкой: внутри абзаца, подписи, заголовка. links={false} — уже внутри ссылки или кнопки. */
export function RichLine({ text, links = true }: { text: string; links?: boolean }) {
  return <Inline nodes={parseInline(text, !links)} />;
}

const HEADING = {
  1: "text-[1.45em] leading-tight",
  2: "text-[1.25em] leading-tight",
  3: "text-[1.1em] leading-snug",
} as const;

function Blocks({ nodes }: { nodes: RichNode[] }): React.ReactNode {
  return nodes.map((n, i) => {
    switch (n.type) {
      case "p":
        return (
          <p key={i} className="m-0 min-w-0 whitespace-pre-line">
            <Inline nodes={n.children} />
          </p>
        );
      case "small":
        return (
          <p key={i} className="m-0 min-w-0 text-[0.8em] text-muted-foreground">
            <Inline nodes={n.children} />
          </p>
        );
      case "heading": {
        const Tag = `h${n.level + 2}` as "h3" | "h4" | "h5";
        return (
          <Tag
            key={i}
            className={cn("m-0 min-w-0 font-display font-semibold text-foreground", HEADING[n.level])}
          >
            <Inline nodes={n.children} />
          </Tag>
        );
      }
      case "ul":
      case "ol": {
        const Tag = n.type;
        return (
          <Tag
            key={i}
            className={cn(
              "m-0 grid min-w-0 gap-1.5 marker:text-primary",
              n.type === "ul" ? "list-disc pl-5" : "list-decimal pl-7",
            )}
          >
            {n.items.map((item, j) => (
              <li key={j} value={item.n} className="min-w-0 whitespace-pre-line">
                <Inline nodes={item.children} />
                {item.sub ? (
                  <div className="mt-1.5 grid gap-1.5">
                    <Blocks nodes={item.sub} />
                  </div>
                ) : null}
              </li>
            ))}
          </Tag>
        );
      }
      case "quote":
        return (
          <blockquote key={i} className="m-0 grid min-w-0 gap-3 border-l-4 border-ink-500 pl-3">
            <Blocks nodes={n.nodes} />
          </blockquote>
        );
      case "code":
        return (
          <pre
            key={i}
            className="m-0 min-w-0 overflow-x-auto rounded-md border bg-background p-3 font-mono text-[0.875em] leading-normal whitespace-pre-wrap text-foreground"
          >
            <code>{n.text}</code>
          </pre>
        );
    }
  });
}

const linkClass =
  "text-amber-300 underline decoration-amber-600 underline-offset-4 break-words hover:decoration-current";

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
      case "underline":
        return (
          <u key={i} className="underline-offset-2">
            <Inline nodes={n.children} />
          </u>
        );
      case "strike":
        return (
          <s key={i}>
            <Inline nodes={n.children} />
          </s>
        );
      case "spoiler":
        return (
          <Spoiler key={i}>
            <Inline nodes={n.children} />
          </Spoiler>
        );
      case "code":
        return (
          <code key={i} className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.875em] text-foreground">
            {n.text}
          </code>
        );
      case "mention":
        return <Mention key={i} kind={n.kind} id={n.id} />;
      case "emoji":
        return (
          // eslint-disable-next-line @next/next/no-img-element -- эмодзи сервера отдаёт Discord
          <img
            key={i}
            src={`https://cdn.discordapp.com/emojis/${n.id}.${n.animated ? "gif" : "webp"}?size=48`}
            alt={`:${n.name}:`}
            title={`:${n.name}:`}
            loading="lazy"
            className="inline-block size-[1.375em] align-[-0.3em] object-contain"
          />
        );
      case "time":
        return (
          <time key={i} className="rounded-sm bg-muted px-1">
            {formatRichTime(n.unix, n.style)}
          </time>
        );
      case "link":
        return n.href.startsWith("/") ? (
          <Link key={i} href={n.href} className={linkClass}>
            <Inline nodes={n.children} />
          </Link>
        ) : (
          <a
            key={i}
            href={n.href}
            title={n.href}
            className={linkClass}
            target="_blank"
            rel="noopener noreferrer nofollow"
          >
            <Inline nodes={n.children} />
          </a>
        );
    }
  });
}
