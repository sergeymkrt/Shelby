"use client";

import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";

export interface LicenseCardView {
  number: string;
  holderName: string;
  staticId: string;
  issuedAt: string;
  expiresAt: string;
  status: "valid" | "expired" | "revoked";
  statusTitle: string;
}

const STATUS_CLASS: Record<LicenseCardView["status"], string> = {
  valid: "border-primary/60 text-primary",
  expired: "border-border text-muted-foreground",
  revoked: "border-destructive/70 text-destructive",
};

/** Электронная лицензия на странице: тот же макет, что и в PNG. */
export function LicenseCard({ l }: { l: LicenseCardView }) {
  return (
    <div className="relative grid aspect-[12/7] w-full max-w-[600px] content-between overflow-hidden rounded-xl border bg-card p-6 sm:p-8">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 bg-primary" />
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-1">
          <span className="overline text-[11px] text-primary">Emergency Medical Services</span>
          <span className="font-display text-xl font-semibold tracking-[-0.02em] sm:text-2xl">
            Лицензия парамедика
          </span>
        </div>
        <span className="font-mono text-lg font-semibold text-primary">№ {l.number}</span>
      </div>
      <div className="grid gap-1">
        <span className="font-display text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
          {l.holderName}
        </span>
        <span className="font-mono text-sm text-muted-foreground">Static ID {l.staticId}</span>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="m-0 grid grid-cols-2 gap-x-8 gap-y-1">
          <dt className="overline text-[10px] text-muted-foreground">Выдана</dt>
          <dt className="overline text-[10px] text-muted-foreground">Действует до</dt>
          <dd className="m-0 font-mono text-sm">{l.issuedAt}</dd>
          <dd className="m-0 font-mono text-sm">{l.expiresAt}</dd>
        </dl>
        <span
          className={cn(
            "inline-flex h-8 items-center rounded-full border px-3 text-[13px] font-semibold",
            STATUS_CLASS[l.status],
          )}
        >
          {l.statusTitle}
        </span>
      </div>
    </div>
  );
}

const W = 1200;
const H = 700;

/** Рисует лицензию в PNG шрифтами и цветами сайта (дизайн-система Shelby) и скачивает файл. */
async function drawPng(l: LicenseCardView): Promise<Blob | null> {
  await document.fonts.ready;
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const display = v("--font-display", "sans-serif");
  const mono = v("--font-mono", "monospace");
  const text = v("--font-text", "sans-serif");
  const c = {
    bg: v("--ink-850", "#1a1816"),
    border: v("--ink-700", "#3a3631"),
    primary: v("--amber-400", "#e8a33d"),
    fg: v("--bone-50", "#f7f3ec"),
    muted: v("--bone-300", "#c9c1b4"),
    danger: v("--destructive", "#e5484d"),
  };

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = c.bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 32);
  ctx.fill();
  ctx.strokeStyle = c.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = c.primary;
  ctx.fillRect(0, 0, 14, H);

  const x = 80;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = c.primary;
  ctx.font = `600 22px ${text}`;
  ctx.fillText("EMERGENCY MEDICAL SERVICES", x, 110);
  ctx.fillStyle = c.fg;
  ctx.font = `600 52px ${display}`;
  ctx.fillText("Лицензия парамедика", x, 175);

  ctx.textAlign = "right";
  ctx.fillStyle = c.primary;
  ctx.font = `600 40px ${mono}`;
  ctx.fillText(`№ ${l.number}`, W - 80, 110);
  ctx.textAlign = "left";

  ctx.fillStyle = c.fg;
  ctx.font = `600 64px ${display}`;
  ctx.fillText(l.holderName, x, 360, W - 160);
  ctx.fillStyle = c.muted;
  ctx.font = `400 30px ${mono}`;
  ctx.fillText(`Static ID ${l.staticId}`, x, 412);

  ctx.font = `600 20px ${text}`;
  ctx.fillText("ВЫДАНА", x, 560);
  ctx.fillText("ДЕЙСТВУЕТ ДО", x + 360, 560);
  ctx.fillStyle = c.fg;
  ctx.font = `400 32px ${mono}`;
  ctx.fillText(l.issuedAt, x, 606);
  ctx.fillText(l.expiresAt, x + 360, 606);

  const tone = l.status === "valid" ? c.primary : l.status === "revoked" ? c.danger : c.muted;
  ctx.font = `600 28px ${text}`;
  const label = l.statusTitle;
  const w = ctx.measureText(label).width + 56;
  ctx.strokeStyle = tone;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(W - 80 - w, 560, w, 60, 30);
  ctx.stroke();
  ctx.fillStyle = tone;
  ctx.fillText(label, W - 80 - w + 28, 600);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

export function DownloadLicense({ l }: { l: LicenseCardView }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const blob = await drawPng(l);
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `license-${l.number}.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } finally {
          setBusy(false);
        }
      }}
    >
      <DownloadIcon />
      Скачать PNG
    </Button>
  );
}
