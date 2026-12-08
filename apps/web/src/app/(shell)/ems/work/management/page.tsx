import { canOpen, richToPlain } from "@shelby/core/site";
import { getEmsMemberNames, listEmsAudit, listStaffSubmissions } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { AuditTable } from "@/components/audit/audit-table";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { answersOf, submissionLink } from "@/lib/forms";
import {
  attentionItems,
  canSeeManagement,
  departmentSummary,
  SERVICE_AUDIT,
  SERVICE_AUDIT_TYPES,
  type ServiceAuditFilter,
} from "@/lib/management";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Панель руководства" };

const PAGE_SIZE = 30;
const PREVIEW_SIZE = 10;
const HELP_SHOWN = 20;
const link = "text-amber-300 no-underline hover:underline";

/** Разделы, куда ведёт панель; показываются те, что зрителю открыты. */
const SECTIONS: { path: string; label?: string }[] = [
  { path: "/ems/work/personnel", label: "Кадры: назначения, переводы, ранги" },
  { path: "/ems/work/reports", label: "Отчёты всех отделов" },
  { path: "/ems/work/ratings" },
  { path: "/ems/work/discipline", label: "Взыскания и обжалования" },
  { path: "/ems/work/absences", label: "Отпуска, в том числе HighStaff" },
  { path: "/ems/work/control" },
  { path: "/ems/documents" },
  { path: "/admin/forms" },
  { path: "/admin/norms" },
  { path: "/calendar" },
];

/**
 * Д8 «Панель руководства» (CD, DCD, ACD): сводка по отделам, «Требует внимания», ссылки на разделы и
 * служебный аудит. Действия — на страницах разделов по их правам (ACD, например, не рассматривает
 * взыскания).
 */
export default async function ManagementPage({
  searchParams,
}: {
  searchParams: Promise<{ audit?: string; before?: string; log?: string }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/management");
  if (!canOpen(viewer.access, page.audience) || !(await canSeeManagement(viewer)))
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={page.path}
        reason="Раздел открыт руководству EMS."
      />
    );

  const sp = await searchParams;
  const filter: ServiceAuditFilter =
    sp.audit && sp.audit in SERVICE_AUDIT ? (sp.audit as ServiceAuditFilter) : "all";
  const before = Number(sp.before) || undefined;
  // Весь журнал — отдельным видом, без сводки.
  const log = sp.log === "1" || !!before;
  const size = log ? PAGE_SIZE : PREVIEW_SIZE;
  const db = getDb();
  const now = new Date();
  const types = filter === "all" ? SERVICE_AUDIT_TYPES : SERVICE_AUDIT[filter].types;
  const [summary, attention, audit, help] = await Promise.all([
    log ? [] : departmentSummary(now),
    log ? [] : attentionItems(viewer, now),
    listEmsAudit(db, { objectTypes: types, before, limit: size + 1 }),
    listStaffSubmissions(db, ["approved"], HELP_SHOWN, "hs_help"),
  ]);
  const shown = audit.slice(0, size);
  const more = audit.length > size;
  const names = await getEmsMemberNames(
    db,
    shown.flatMap((r) => (r.actorId ? [r.actorId] : [])),
  );
  const auditHref = (f: ServiceAuditFilter, b?: number, full = log) => {
    const q = new URLSearchParams();
    if (f !== "all") q.set("audit", f);
    if (full) q.set("log", "1");
    if (b) q.set("before", String(b));
    const s = q.toString();
    return `/ems/work/management${s ? `?${s}` : ""}#audit`;
  };
  const sections = SECTIONS.map((s) => ({ ...s, page: pageByPath(s.path) })).filter((s) =>
    canOpen(viewer.access, s.page.audience),
  );
  const total = (k: keyof (typeof summary)[number]) =>
    summary.reduce((n, r) => n + (typeof r[k] === "number" ? (r[k] as number) : 0), 0);
  const num = (n: number, warn = false) =>
    n ? (
      <span className={warn ? "font-semibold text-destructive" : undefined}>{n}</span>
    ) : (
      <span className="text-muted-foreground">0</span>
    );
  const busy = summary.some((r) =>
    Object.entries(r).some(([k, v]) => k !== "staff" && typeof v === "number" && v),
  );
  /** Телефон: нули в карточке отдела не показываем. */
  const phone = (n: number, label: string) => (n ? { "data-label": label } : { "data-phone": "hide" });
  const groups = [...new Set(attention.map((i) => i.group))];

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={page.title}
        lead="Сводка по отделам, что требует внимания, разделы и служебный аудит. Решения принимаются на страницах разделов — по вашим правам."
      />

      {log ? (
        <Link href="/ems/work/management" className={`${link} justify-self-start text-sm`}>
          ← К сводке
        </Link>
      ) : (
        <>
          <section className="grid gap-3" aria-labelledby="summary-h">
            <h2 id="summary-h" className="m-0 text-lg font-semibold">
              Сводка по отделам
            </h2>
            <div className="overflow-x-auto rounded-xl border">
              <table className="phone-cards w-full border-collapse text-sm">
                <thead className="bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Отдел</th>
                    <th className="px-3 py-2 text-right font-medium">Сотрудники</th>
                    <th className="px-3 py-2 text-right font-medium">Отчёты ожидают</th>
                    <th className="px-3 py-2 text-right font-medium">На рассмотрении</th>
                    <th className="px-3 py-2 text-right font-medium">Недельники приняты</th>
                    <th className="px-3 py-2 text-right font-medium">Взыскания на одобрении</th>
                    <th className="px-3 py-2 text-right font-medium">Действуют</th>
                    <th className="px-3 py-2 text-right font-medium">Просрочена отработка</th>
                    <th className="px-3 py-2 text-right font-medium">Отсутствуют сейчас</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {summary.map((r) => (
                    <tr key={r.department || "none"} className="border-t bg-card">
                      <td className="px-3 py-2 font-sans max-md:font-semibold" data-phone="wide">
                        {r.department ? (
                          <Link href={`/ems/work/reports?dept=${r.department}`} className={link}>
                            {r.department}
                          </Link>
                        ) : (
                          "Без отдела"
                        )}
                      </td>
                      <td className="px-3 py-2 text-right" data-label="Сотрудники">
                        {r.department ? num(r.staff) : "—"}
                      </td>
                      <td className="px-3 py-2 text-right" {...phone(r.reportsPending, "Отчёты ожидают")}>
                        {num(r.reportsPending)}
                      </td>
                      <td className="px-3 py-2 text-right" {...phone(r.reportsTaken, "На рассмотрении")}>
                        {num(r.reportsTaken)}
                      </td>
                      <td className="px-3 py-2 text-right" {...phone(r.weekliesApproved, "Недельники")}>
                        {num(r.weekliesApproved)}
                      </td>
                      <td
                        className="px-3 py-2 text-right"
                        {...phone(r.punishmentsPending, "Взыскания на одобрении")}
                      >
                        {num(r.punishmentsPending)}
                      </td>
                      <td
                        className="px-3 py-2 text-right"
                        {...phone(r.punishmentsActive, "Взыскания действуют")}
                      >
                        {num(r.punishmentsActive)}
                      </td>
                      <td
                        className="px-3 py-2 text-right"
                        {...phone(r.punishmentsOverdue, "Просрочена отработка")}
                      >
                        {num(r.punishmentsOverdue, true)}
                      </td>
                      <td className="px-3 py-2 text-right" {...phone(r.absentNow, "Отсутствуют")}>
                        {num(r.absentNow)}
                      </td>
                    </tr>
                  ))}
                  <tr className={cn("border-t bg-muted font-medium", !busy && "max-md:hidden!")}>
                    <td className="px-3 py-2 font-sans max-md:font-semibold" data-phone="wide">
                      Всего
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground" data-phone="hide">
                      —
                    </td>
                    <td
                      className="px-3 py-2 text-right"
                      {...phone(total("reportsPending"), "Отчёты ожидают")}
                    >
                      {total("reportsPending")}
                    </td>
                    <td className="px-3 py-2 text-right" {...phone(total("reportsTaken"), "На рассмотрении")}>
                      {total("reportsTaken")}
                    </td>
                    <td className="px-3 py-2 text-right" {...phone(total("weekliesApproved"), "Недельники")}>
                      {total("weekliesApproved")}
                    </td>
                    <td
                      className="px-3 py-2 text-right"
                      {...phone(total("punishmentsPending"), "Взыскания на одобрении")}
                    >
                      {total("punishmentsPending")}
                    </td>
                    <td
                      className="px-3 py-2 text-right"
                      {...phone(total("punishmentsActive"), "Взыскания действуют")}
                    >
                      {total("punishmentsActive")}
                    </td>
                    <td
                      className="px-3 py-2 text-right"
                      {...phone(total("punishmentsOverdue"), "Просрочена отработка")}
                    >
                      {total("punishmentsOverdue")}
                    </td>
                    <td className="px-3 py-2 text-right" {...phone(total("absentNow"), "Отсутствуют")}>
                      {total("absentNow")}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="m-0 text-xs text-muted-foreground">
              Сотрудник в двух отделах считается в обоих. Недельники — за неделю, окно которой сейчас открыто.
            </p>
          </section>

          <section className="grid gap-3" aria-labelledby="attention-h">
            <h2 id="attention-h" className="m-0 text-lg font-semibold">
              Требует внимания
            </h2>
            {groups.length ? (
              <div className="grid gap-4 md:grid-cols-2">
                {groups.map((g) => (
                  <div key={g} className="grid content-start gap-2 rounded-xl border bg-card p-4">
                    <h3 className="m-0 text-sm font-semibold">{g}</h3>
                    <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
                      {attention
                        .filter((i) => i.group === g)
                        .map((i) => (
                          <li key={i.key} className="flex flex-wrap items-baseline gap-x-2">
                            <Link href={i.link} className={link}>
                              {i.title}
                            </Link>
                            {i.note ? <span className="text-xs text-muted-foreground">{i.note}</span> : null}
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">Ничего не ждёт.</p>
            )}
          </section>

          <section className="grid gap-3" aria-labelledby="help-h">
            <h2 id="help-h" className="m-0 text-lg font-semibold">
              Помощь старшего состава
            </h2>
            {help.length ? (
              <ul className="m-0 grid list-none gap-2 p-0 text-sm">
                {help.map(({ s }) => (
                  <li key={s.id} className="grid gap-1 rounded-lg border bg-card px-4 py-3">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <Link href={submissionLink(s.token)} className={link}>
                        {s.subjectName ?? `№${s.id}`}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        благодарит {s.authorName ?? s.authorId} · {formatMsk(s.createdAt)}
                      </span>
                    </span>
                    <span className="line-clamp-3 break-words whitespace-pre-line">
                      {Object.values(answersOf(s.answers))
                        .filter((v) => typeof v === "string")
                        .map((v) => richToPlain(v))
                        .join("\n")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">Отчётов о помощи пока нет.</p>
            )}
          </section>

          <section className="grid gap-3" aria-labelledby="sections-h">
            <h2 id="sections-h" className="m-0 text-lg font-semibold">
              Разделы
            </h2>
            <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3">
              {sections.map((s) => (
                <li key={s.path}>
                  <Link
                    href={s.path}
                    className="grid gap-0.5 rounded-lg border bg-muted px-4 py-3 text-foreground no-underline hover:border-primary/50"
                  >
                    <span className="text-[15px] font-medium">{s.page.nav ?? s.page.title}</span>
                    <span className="text-xs text-muted-foreground">{s.label ?? s.page.lead}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <section id="audit" className="grid gap-3 scroll-mt-20" aria-labelledby="audit-h">
        <h2 id="audit-h" className="m-0 text-lg font-semibold">
          Служебный аудит
        </h2>
        <nav aria-label="Фильтр аудита" className="flex flex-wrap gap-2">
          {(Object.keys(SERVICE_AUDIT) as ServiceAuditFilter[]).map((f) => (
            <Link
              key={f}
              href={auditHref(f)}
              aria-current={f === filter ? "page" : undefined}
              className={`inline-flex h-8 items-center rounded-full border px-3 text-[13px] no-underline ${
                f === filter
                  ? "border-primary/60 text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {SERVICE_AUDIT[f].label}
            </Link>
          ))}
        </nav>
        {shown.length ? (
          <AuditTable rows={shown} names={names} />
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            {before ? "Раньше записей нет." : "Записей нет."}
          </p>
        )}
        <div className="flex gap-3">
          {before ? (
            <Link href={auditHref(filter)} className="text-sm text-amber-300">
              К новым
            </Link>
          ) : null}
          {more && !log ? (
            <Link href={auditHref(filter, undefined, true)} className="text-sm text-amber-300">
              Весь журнал
            </Link>
          ) : more ? (
            <Link href={auditHref(filter, shown.at(-1)!.id)} className="text-sm text-amber-300">
              Раньше
            </Link>
          ) : null}
        </div>
      </section>
    </>
  );
}
