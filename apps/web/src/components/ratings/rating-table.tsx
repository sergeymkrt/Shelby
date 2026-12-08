import Link from "next/link";
import type { RatingEntry } from "@/lib/ratings";

const fmt = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });

/** Рейтинг отдела за неделю: место, сотрудник, ранг, действия, баллы, принятый недельник. */
export function RatingTable({ rows, reports }: { rows: readonly RatingEntry[]; reports: boolean }) {
  if (!rows.length) return <p className="m-0 text-sm text-muted-foreground">В отделе нет сотрудников.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="phone-cards w-full border-collapse text-sm">
        <thead className="bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Место</th>
            <th className="px-3 py-2 font-medium">Сотрудник</th>
            <th className="px-3 py-2 font-medium">Ранг</th>
            <th className="px-3 py-2 text-right font-medium">Действия</th>
            <th className="px-3 py-2 text-right font-medium">Баллы</th>
            <th className="px-3 py-2 font-medium">Недельник</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.userId} className="border-t bg-card">
              <td className="px-3 py-2 font-mono">
                {r.place === null ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <span className={r.place === 1 ? "font-semibold text-amber-300" : undefined}>
                    {r.place}
                  </span>
                )}
              </td>
              <td className="px-3 py-2" data-phone="title">
                {r.name}
                <span className="block font-mono text-xs text-muted-foreground">{r.staticId ?? "—"}</span>
              </td>
              <td className="px-3 py-2 font-mono" data-label="Ранг">
                {r.rank ?? "—"}
              </td>
              <td className="px-3 py-2 text-right font-mono" data-label="Действия">
                {r.points === null ? "—" : r.actions}
              </td>
              <td className="px-3 py-2 text-right font-mono" data-label="Баллы">
                {r.points === null ? "0" : fmt(r.points)}
              </td>
              <td className="px-3 py-2" data-label="Недельник">
                {r.reportId === null ? (
                  <span className="text-muted-foreground">не принят</span>
                ) : reports ? (
                  <Link href={`/ems/work/reports/${r.reportId}`} className="no-underline hover:underline">
                    №{r.reportId}
                  </Link>
                ) : (
                  "принят"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
