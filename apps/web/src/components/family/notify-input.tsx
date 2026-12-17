"use client";

import {
  COLORS,
  FOOTER_TEXT,
  LOG_ACTION_LABELS,
  LOG_EVENTS,
  NOTIFY_SAMPLE,
  NOTIFY_SPECS,
  NOTIFY_VARS,
  type NotifyKind,
  renderNotify,
} from "@shelby/core";
import { EmbedPreview } from "@/components/discord/embed-preview";

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";

/** Цвет: палитра и HEX. Пусто — цвет по умолчанию. */
export function ColorInput({
  value,
  onChange,
  label,
  emptyLabel,
  fallback,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  emptyLabel?: string;
  fallback: number;
}) {
  const shown = value || `#${fallback.toString(16).padStart(6, "0")}`;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input
        type="color"
        value={shown}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="h-10 w-14 cursor-pointer rounded-md border border-input bg-muted p-1"
      />
      <input
        value={value}
        placeholder={shown}
        onChange={(e) => onChange(e.target.value)}
        maxLength={7}
        aria-label={`${label}, HEX`}
        className={`${control} max-w-32 font-mono`}
      />
      {value && emptyLabel ? (
        <button
          type="button"
          onClick={() => onChange("")}
          className="text-sm text-muted-foreground underline"
        >
          {emptyLabel}
        </button>
      ) : null}
    </span>
  );
}

const hexToInt = (v: string) => (/^#[0-9a-f]{6}$/i.test(v) ? parseInt(v.slice(1), 16) : null);

/** Шаблон оповещения: включение, заголовок, текст, цвет, переменные и предпросмотр. */
export function TemplateInput({
  kind,
  value,
  onChange,
  welcomeText,
}: {
  kind: NotifyKind;
  value: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
  /** Приветствие: текст из соседнего поля — для предпросмотра. */
  welcomeText?: string;
}) {
  const spec = NOTIFY_SPECS[kind];
  const set = (k: string, v: string) => onChange({ ...value, [k]: v });
  const base = spec.baseColor ?? COLORS.info;
  const text = spec.titleOnly ? (welcomeText ?? "") : (value.text ?? "");
  const color = hexToInt(value.color ?? "") ?? base;
  const sample = { ...NOTIFY_SAMPLE };
  return (
    <div className="grid gap-3">
      {spec.titleOnly ? null : (
        <span className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.enabled === "1"}
            onChange={(e) => set("enabled", e.target.checked ? "1" : "")}
            className="size-4 accent-primary"
          />
          <span className="text-sm">{value.enabled === "1" ? "Отправляется" : "Не отправляется"}</span>
        </span>
      )}
      <label className="grid gap-1">
        <span className="text-sm text-muted-foreground">Заголовок</span>
        <input
          value={value.title ?? ""}
          maxLength={256}
          onChange={(e) => set("title", e.target.value)}
          className={control}
        />
      </label>
      {spec.titleOnly ? null : (
        <label className="grid gap-1">
          <span className="text-sm text-muted-foreground">Текст</span>
          <textarea
            value={value.text ?? ""}
            maxLength={4000}
            rows={4}
            onChange={(e) => set("text", e.target.value)}
            className="w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px] text-foreground"
          />
        </label>
      )}
      <div className="grid gap-1">
        <span className="text-sm text-muted-foreground">Цвет</span>
        <ColorInput
          value={value.color ?? ""}
          onChange={(v) => set("color", v)}
          label="Цвет оповещения"
          emptyLabel="По умолчанию"
          fallback={base}
        />
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        Переменные:{" "}
        {spec.vars.map((v, i) => (
          <span key={v}>
            {i ? ", " : ""}
            <code className="font-mono">{`{${v}}`}</code> — {NOTIFY_VARS[v]}
          </span>
        ))}
        .
      </p>
      <div className="grid gap-1">
        <span className="text-sm text-muted-foreground">Предпросмотр</span>
        <EmbedPreview
          message={{
            embeds: [
              {
                title: renderNotify(kind, value.title ?? "", sample),
                description: renderNotify(kind, text, sample),
                color,
                footer: { text: FOOTER_TEXT },
              },
            ],
          }}
        />
      </div>
    </div>
  );
}

/** Категория аудита: выключить целиком или отдельные события. */
export function LogOffInput({
  category,
  value,
  onChange,
}: {
  category: string;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const events = LOG_EVENTS[category as keyof typeof LOG_EVENTS] ?? [];
  const all = value.includes("*");
  const off = new Set(value);
  return (
    <div className="grid gap-2">
      <span className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={!all}
          onChange={(e) => onChange(e.target.checked ? [] : ["*"])}
          className="size-4 accent-primary"
        />
        <span className="text-sm">
          {all ? "Категория выключена" : off.size ? `Включена, выключено событий: ${off.size}` : "Включена"}
        </span>
      </span>
      {all || !events.length ? null : (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">События ({events.length})</summary>
          <ul className="m-0 mt-2 grid list-none gap-1 p-0 sm:grid-cols-2">
            {events.map((a) => (
              <li key={a}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!off.has(a)}
                    onChange={(e) =>
                      onChange(e.target.checked ? value.filter((x) => x !== a) : [...value, a])
                    }
                    className="size-4 accent-primary"
                  />
                  <span>{LOG_ACTION_LABELS[a] ?? a}</span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
