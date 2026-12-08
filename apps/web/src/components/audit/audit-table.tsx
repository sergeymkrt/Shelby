import type { EmsAuditRow } from "@shelby/db/site";
import { formatMsk } from "@/lib/format";

/** Журнал действий: когда (МСК), кто (имя, иначе ID; без автора — бот EMS), что. */
export function AuditTable({
  rows,
  names,
  technical = false,
}: {
  rows: readonly EmsAuditRow[];
  names: ReadonlyMap<string, string>;
  /** Код действия рядом с описанием — для админки. */
  technical?: boolean;
}) {
  return (
    <section className="overflow-x-auto rounded-xl border bg-card">
      <table className="phone-cards w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="h-10 px-4 font-medium">Когда</th>
            <th className="h-10 px-4 font-medium">Кто</th>
            <th className="h-10 px-4 font-medium">Что</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b align-top last:border-0">
              <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">
                {formatMsk(r.at)}
              </td>
              <td className="px-4 py-3">
                {r.actorId ? (
                  (names.get(r.actorId) ?? <span className="font-mono text-xs">{r.actorId}</span>)
                ) : (
                  <span className="text-muted-foreground">бот EMS</span>
                )}
              </td>
              <td className="px-4 py-3" data-phone="wide">
                {r.summary}
                {technical ? (
                  <span className="ml-2 font-mono text-xs text-muted-foreground">{r.action}</span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
