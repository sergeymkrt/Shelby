import { parseIso } from "@shelby/core";
import Link from "next/link";
import type * as React from "react";
import { formatMsk, formatMskDay } from "@/lib/format";
import { REPORT_STATUS_TITLE } from "@/lib/famq-shared";

/** Время из таблиц бота (ISO МСК) — «дд.мм.гггг чч:мм». */
export const botTime = (iso: string | null | undefined) => {
  const d = parseIso(iso ?? null);
  return d ? formatMsk(d) : "—";
};
export const botDay = (iso: string | null | undefined) => {
  const d = parseIso(iso ?? null);
  return d ? formatMskDay(d) : "—";
};

/** Блок кабинета: заголовок, ссылка «Все →», содержимое. */
export function Block({
  title,
  href,
  more = "Все",
  children,
  id,
}: {
  title: string;
  href?: string;
  more?: string;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="grid content-start gap-3 rounded-xl border bg-card p-5" aria-label={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.01em]">{title}</h2>
        {href ? (
          <Link href={href} className="text-sm text-amber-300 no-underline hover:underline">
            {more} →
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 text-sm text-muted-foreground">{children}</p>
);

const STATUS_TONE: Record<string, string> = {
  PENDING: "text-primary",
  APPROVED: "text-success",
  REJECTED: "text-destructive",
};

export interface ReportRow {
  id: number;
  categoryName: string;
  optionName: string;
  quantity: number;
  unit: string | null;
  totalAmount: number;
  status: string;
  paid: number;
  rejectReason: string | null;
  createdAt: string;
}

/** Статус отчёта для участника: «Ожидает», «Начислено», «Выплачено», «Отклонён». */
export function reportState(r: Pick<ReportRow, "status" | "paid">): { title: string; tone: string } {
  if (r.status === "APPROVED")
    return r.paid
      ? { title: "Выплачено", tone: "text-muted-foreground" }
      : { title: "Начислено", tone: "text-success" };
  return {
    title: r.status === "PENDING" ? "Ожидает проверки" : (REPORT_STATUS_TITLE[r.status] ?? r.status),
    tone: STATUS_TONE[r.status] ?? "",
  };
}

/** Список отчётов участника: что, сколько, сумма, статус. */
export function ReportList({ rows, money }: { rows: ReportRow[]; money: (n: number) => string }) {
  if (!rows.length) return <Empty>Отчётов пока нет.</Empty>;
  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {rows.map((r) => {
        const st = reportState(r);
        return (
          <li key={r.id} className="grid gap-0.5 rounded-lg border px-3 py-2">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium">
                #{r.id} · {r.categoryName} — {r.optionName}
              </span>
              <span className="font-semibold tabular-nums">{money(r.totalAmount)}</span>
            </span>
            <span className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground">
              <span>
                {r.quantity}
                {r.unit ? ` ${r.unit}` : " шт"} · {botTime(r.createdAt)}
              </span>
              <span className={st.tone}>{st.title}</span>
            </span>
            {r.status === "REJECTED" && r.rejectReason ? (
              <span className="text-sm text-muted-foreground">Причина: {r.rejectReason}</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Таблица рейтинга по контрактам: место, имя, отчёты, сумма. Своя строка выделена. */
export function RatingTable({
  rows,
  me,
  money,
}: {
  rows: { memberId: string; place: number; name: string; reports: number; sum: number }[];
  me: string | null;
  money: (n: number) => string;
}) {
  if (!rows.length) return <Empty>За период одобренных контрактов нет.</Empty>;
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground">
        <tr>
          <th className="py-1 pr-2 font-normal">#</th>
          <th className="py-1 pr-2 font-normal">Участник</th>
          <th className="py-1 pr-2 text-right font-normal">Отчётов</th>
          <th className="py-1 text-right font-normal">Сумма</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.memberId} className={r.memberId === me ? "bg-primary/10 font-semibold" : ""}>
            <td className="py-1 pr-2 tabular-nums">{r.place}</td>
            <td className="py-1 pr-2">{r.name}</td>
            <td className="py-1 pr-2 text-right tabular-nums">{r.reports}</td>
            <td className="py-1 text-right tabular-nums">{money(r.sum)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
