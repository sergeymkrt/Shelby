import { parseTruancyPoints } from "@shelby/core/site";
import type { EmsTruancyCheckRow } from "@shelby/db/site";
import type { LiveCheckValue } from "@/components/truancy/truancy-forms";

/** Строка базы → то, что получает клиентская карточка своей проверки. */
export function liveValue(c: EmsTruancyCheckRow): LiveCheckValue {
  let evidence = { files: [] as string[], links: [] as string[] };
  try {
    if (c.evidence) {
      const v = JSON.parse(c.evidence) as Partial<typeof evidence>;
      evidence = { files: v.files ?? [], links: v.links ?? [] };
    }
  } catch {
    // пусто
  }
  return {
    id: c.id,
    routeNumber: c.routeNumber,
    points: parseTruancyPoints(c.points),
    startsAt: c.startsAt.getTime(),
    status: c.status,
    finishedAt: c.finishedAt?.getTime() ?? null,
    rejectReason: c.rejectReason,
    statics: c.statics ?? "",
    comment: c.comment,
    evidence,
  };
}
