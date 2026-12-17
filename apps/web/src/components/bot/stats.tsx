import Link from "next/link";
import { PERIODS } from "@/lib/bot-stats-periods";

/** Выбор периода ссылками: остальные параметры адреса сохраняются. */
export function PeriodPicker({
  current,
  base,
  params,
}: {
  current: string;
  base: string;
  params: Record<string, string>;
}) {
  return (
    <nav className="flex flex-wrap gap-1" aria-label="Период">
      {PERIODS.map((p) => {
        const q = new URLSearchParams({ ...params, period: p.key });
        for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
        const active = p.key === current;
        return (
          <Link
            key={p.key}
            href={`${base}?${q}`}
            aria-current={active ? "true" : undefined}
            className={`rounded-md border px-3 py-1.5 text-sm no-underline ${active ? "border-primary bg-primary/10 font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {p.title}
          </Link>
        );
      })}
    </nav>
  );
}

/** Показатель: число, подпись, пояснение. null — «Нет данных» (не ноль). */
export function StatTile({
  label,
  value,
  hint,
  href,
  tone,
}: {
  label: string;
  value: string | number | null;
  hint?: string;
  href?: string;
  tone?: "warn" | "bad";
}) {
  const body = (
    <>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span
        className={`font-display text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-destructive" : tone === "warn" ? "text-primary" : "text-foreground"}`}
      >
        {value === null ? (
          <span className="text-base font-normal text-muted-foreground">Нет данных</span>
        ) : (
          value
        )}
      </span>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </>
  );
  const cls = "grid h-full content-start gap-1 rounded-xl border bg-card p-4 no-underline";
  return href ? (
    <Link href={href} className={`${cls} transition-colors hover:border-primary/50`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function StatGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

/** Горизонтальные полосы одной серии: подпись, полоса, значение. Подпись и значение — текстом. */
export function BarList({
  title,
  rows,
  empty = "Нет данных за период.",
}: {
  title: string;
  rows: { label: string; value: number; text?: string }[];
  empty?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <section className="grid gap-2 rounded-xl border bg-card p-4" aria-label={title}>
      <h3 className="m-0 text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="m-0 grid list-none gap-1.5 p-0">
          {rows.map((r, i) => (
            <li
              key={i}
              className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm"
              title={`${r.label}: ${r.text ?? r.value}`}
            >
              <span className="truncate">{r.label}</span>
              <span className="h-2 rounded-full bg-muted">
                <span
                  className="block h-2 rounded-full bg-primary"
                  style={{ width: `${Math.max(2, (Math.abs(r.value) / max) * 100)}%` }}
                />
              </span>
              <span className="tabular-nums text-muted-foreground">{r.text ?? r.value}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const MSK_MS = 3 * 3_600_000;
const mskDay = (d: Date) => new Date(d.getTime() + MSK_MS).toISOString().slice(0, 10);

/** Все дни от начала (периода или первых данных) до сегодня по МСК; не больше 120 столбцов. */
function fillDays(rows: { day: string; value: number }[], from: Date | null) {
  if (rows.length === 0 && !from) return rows;
  const byDay = new Map(rows.map((r) => [r.day, r.value]));
  const first = from ? mskDay(from) : rows[0]!.day;
  const out: { day: string; value: number }[] = [];
  const end = mskDay(new Date());
  for (let d = new Date(`${first}T00:00:00Z`); out.length < 400; d = new Date(d.getTime() + 86_400_000)) {
    const day = d.toISOString().slice(0, 10);
    out.push({ day, value: byDay.get(day) ?? 0 });
    if (day >= end) break;
  }
  return out.slice(-120);
}

const dayLabel = (day: string) => {
  const [, m, d] = day.split("-");
  return `${d}.${m}`;
};

/**
 * Столбцы по дням (одна серия, ось от нуля). Подсказка — при наведении на столбец, таблица — под графиком.
 * Дни без событий в данных бота не хранятся: столбца для них нет.
 */
export function DayColumns({
  title,
  rows,
  unit,
  from,
}: {
  title: string;
  rows: { day: string; value: number }[];
  unit: string;
  /** Начало периода: дни без событий до сегодня — нулевые столбцы (событий не было). */
  from: Date | null;
}) {
  rows = fillDays(rows, from);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="grid gap-2 rounded-xl border bg-card p-4" aria-label={title}>
      <h3 className="m-0 text-sm font-semibold">{title}</h3>
      {rows.every((r) => r.value === 0) ? (
        <p className="m-0 text-sm text-muted-foreground">Нет данных за период.</p>
      ) : (
        <>
          <div className="flex h-32 items-end justify-center gap-[2px] border-b border-border/60" aria-hidden>
            {rows.map((r) => (
              <div
                key={r.day}
                className="group relative flex h-full max-w-6 min-w-1 flex-1 items-end"
                title={`${dayLabel(r.day)}: ${r.value} ${unit}`}
              >
                <div
                  className="w-full rounded-t bg-primary group-hover:opacity-80"
                  style={{ height: r.value ? `${Math.max(3, (r.value / max) * 100)}%` : "0" }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-xs text-muted-foreground" aria-hidden>
            <span>{dayLabel(rows[0]!.day)}</span>
            <span>{dayLabel(rows[rows.length - 1]!.day)}</span>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Таблица</summary>
            <table className="mt-2 w-full">
              <tbody>
                {rows.map((r) => (
                  <tr key={r.day} className="border-t">
                    <td className="py-1">{dayLabel(r.day)}</td>
                    <td className="py-1 text-right tabular-nums">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
