import { canOpen } from "@shelby/core/site";
import { getEmsMemberNames, listEmsAudit } from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { ScrollTextIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AuditTable } from "@/components/audit/audit-table";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Журнал действий" };

/** Фильтры журнала → типы объектов. Новые разделы сайта добавляют сюда свои типы. */
const FILTERS = {
  all: { label: "Всё", types: [] as string[] },
  rights: { label: "Роли и права", types: ["role_map", "grant"] },
  member: { label: "Роли участников", types: ["member"] },
  content: { label: "Тексты сайта", types: ["content"] },
  discord: { label: "Discord", types: ["outbox"] },
  cleanup: { label: "Очистка", types: ["cleanup"] },
} as const;
type Filter = keyof typeof FILTERS;

const PAGE_SIZE = 50;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Ж6 «Журнал действий»: роли сайта, точечные права, роли участников в Discord, тексты сайта, очередь Discord. */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string | string[]; before?: string | string[] }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/admin/audit");
  if (!canOpen(viewer.access, page.audience)) {
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  }

  const params = await searchParams;
  const type = first(params.type);
  const filter: Filter = type && type in FILTERS ? (type as Filter) : "all";
  const before = Number(first(params.before)) || undefined;

  const db = getDb();
  const rows = await listEmsAudit(db, { objectTypes: FILTERS[filter].types, before, limit: PAGE_SIZE + 1 });
  const shown = rows.slice(0, PAGE_SIZE);
  const more = rows.length > PAGE_SIZE;
  const names = await getEmsMemberNames(
    db,
    shown.flatMap((r) => (r.actorId ? [r.actorId] : [])),
  );
  const href = (f: Filter, b?: number) => {
    const q = new URLSearchParams();
    if (f !== "all") q.set("type", f);
    if (b) q.set("before", String(b));
    const s = q.toString();
    return s ? `/admin/audit?${s}` : "/admin/audit";
  };

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        title={page.title}
        lead="Кто, когда и что изменил. Время — московское. Заявки, решения и кадровые действия появятся здесь вместе со своими разделами."
      />

      <nav aria-label="Фильтр журнала" className="flex flex-wrap gap-2">
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <Link
            key={f}
            href={href(f)}
            aria-current={f === filter ? "page" : undefined}
            className={`inline-flex h-8 items-center rounded-full border px-3 text-[13px] no-underline ${
              f === filter
                ? "border-primary/60 text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {FILTERS[f].label}
          </Link>
        ))}
      </nav>

      {shown.length ? (
        <AuditTable rows={shown} names={names} technical />
      ) : (
        <EmptyState icon={<ScrollTextIcon strokeWidth={1.75} />} title="Записей нет">
          {before ? "Раньше записей нет." : "Здесь появятся изменения ролей и прав."}
        </EmptyState>
      )}

      <div className="flex gap-3">
        {before ? (
          <Link href={href(filter)} className="text-sm text-amber-300">
            К новым
          </Link>
        ) : null}
        {more ? (
          <Link href={href(filter, shown.at(-1)!.id)} className="text-sm text-amber-300">
            Раньше
          </Link>
        ) : null}
      </div>
    </>
  );
}
