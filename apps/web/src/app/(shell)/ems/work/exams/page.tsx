import {
  EXAM_DEPARTMENTS,
  type ExamDepartment,
  examKindAllowed,
  type ExamKind,
  isExamDepartment,
} from "@shelby/core/site";
import { examDashboard, listEmsExams } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { ExamList } from "@/components/exams/exam-status";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { examRights } from "@/lib/exams";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { TabsRow } from "@/components/tabs-row";

export const metadata: Metadata = { title: "Приём экзаменов" };

type Search = { dept?: string; kind?: string; tab?: string; q?: string };

const TABS = {
  free: "Ожидают",
  mine: "Мои в работе",
  taken: "Взяты",
  scheduled: "Назначенные",
  done: "Сданные / не сданные",
  cancelled: "Отменённые",
} as const;
type Tab = keyof typeof TABS;

const field =
  "h-9 rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

function Counter({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link
      href={href}
      className="grid grid-cols-[minmax(0,1fr)] content-between gap-1 rounded-lg border bg-muted p-2.5 sm:p-4 text-foreground no-underline hover:border-primary/50"
    >
      <span className="eyebrow text-[11px] text-muted-foreground max-sm:tracking-normal max-sm:normal-case">
        {label}
      </span>
      <span className="font-display text-2xl font-semibold">{value}</span>
    </Link>
  );
}

/**
 * Сервис экзаменов (Г1, Г3, Г4): записи отдела по вкладкам — ждут экзаменатора, мои в работе, взяты,
 * назначенные, сданные / не сданные, отменённые. Экзамены и лекции IN ведёт DI. Открыт тем, кто
 * принимает экзамены хотя бы одного отдела.
 */
export default async function ExamsServicePage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/exams");
  const me = viewer.discordId;
  const rights = await examRights(viewer);
  if (!me || !rights.conduct.length)
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={page.path}
        reason="Раздел открыт экзаменаторам отделов и руководству."
      />
    );
  const sp = await searchParams;
  const db = getDb();
  // Сколько ждёт по каждому отделу (экзамены и лекции): число на вкладке отдела, и без выбора открывается
  // отдел, где есть работа, — а не первый по порядку с нулями.
  const perDept = new Map(
    await Promise.all(
      rights.conduct.map(async (d) => {
        const x = await examDashboard(db, [d], me);
        return [d, x.free + x.mine] as const;
      }),
    ),
  );
  const dept: ExamDepartment =
    isExamDepartment(sp.dept) && rights.conduct.includes(sp.dept)
      ? sp.dept
      : (rights.conduct.find((d) => (perDept.get(d) ?? 0) > 0) ?? rights.conduct[0]!);
  const tab: Tab = sp.tab && sp.tab in TABS ? (sp.tab as Tab) : "free";
  // Лекции — только у IN и отдельно от экзаменов (№79).
  const lectures = examKindAllowed("lecture", dept);
  const [exams, lecturesDash] = await Promise.all([
    examDashboard(db, [dept], me, "exam"),
    lectures ? examDashboard(db, [dept], me, "lecture") : null,
  ]);
  // Без выбора — лекции, если ждут только они (иначе вкладка «Экзамены» с нулями).
  const pick =
    sp.kind ??
    (lecturesDash && lecturesDash.free + lecturesDash.mine > 0 && !(exams.free + exams.mine)
      ? "lecture"
      : "exam");
  const kind: ExamKind = lectures && pick === "lecture" ? "lecture" : "exam";
  const filters = {
    departments: [dept],
    kind,
    q: sp.q,
    limit: 200,
    ...(tab === "mine" ? { tab: "open", examinerId: me } : { tab }),
  };
  const rows = await listEmsExams(db, filters);
  const waiting = { exam: exams.free, lecture: lecturesDash?.free ?? 0 };
  const dash = (kind === "lecture" && lecturesDash) || exams;
  const configure = rights.configure.includes(dept) ? dept : rights.configure[0];
  const href = (patch: Partial<Search>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ dept, kind: lectures ? kind : undefined, tab, q: sp.q, ...patch }))
      if (v) q.set(k, v);
    return `?${q.toString()}`;
  };

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={page.title}
        lead="Запись → экзаменатор берёт в работу → назначает время и голосовой канал → «Сдан» или «Не сдан». Экзамены и лекции IN ведёт DI."
        actions={
          configure ? (
            <Link
              href={`/admin/norms?scope=${configure === dept ? kind : "exam"}-${configure}`}
              className="text-sm text-amber-300 no-underline hover:underline"
            >
              {configure === dept && kind === "lecture" ? "Список лекций" : "Список экзаменов"}
            </Link>
          ) : null
        }
      />
      {rights.conduct.length > 1 ? (
        <div role="tablist" aria-label="Отдел" className="flex flex-wrap gap-1">
          {EXAM_DEPARTMENTS.filter((d) => rights.conduct.includes(d)).map((d) => (
            <Link
              key={d}
              role="tab"
              aria-selected={d === dept}
              href={`?dept=${d}`}
              className={cn(
                "inline-flex h-8 items-center rounded-full px-3 text-sm no-underline",
                d === dept
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground hover:bg-ink-700",
              )}
            >
              {d === "IN" ? "IN (ведёт DI)" : d}
              {perDept.get(d) ? (
                <span
                  className={cn(
                    "ml-1.5 inline-grid h-5 min-w-5 place-items-center rounded-full px-1.5 font-mono text-[11px] font-semibold",
                    d === dept ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground",
                  )}
                >
                  <span className="sr-only">ждут: </span>
                  {perDept.get(d)}
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      ) : null}
      {lectures ? (
        <nav aria-label="Экзамены и лекции" className="flex flex-wrap gap-1">
          {(["exam", "lecture"] as const).map((k) => (
            <Link
              key={k}
              href={href({ kind: k, q: undefined })}
              aria-current={k === kind ? "page" : undefined}
              className={cn(
                "inline-flex h-8 items-center rounded-full px-3 text-sm no-underline",
                k === kind
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground hover:bg-ink-700",
              )}
            >
              {k === "lecture" ? "Лекции" : "Экзамены"}
              {waiting[k] ? ` · ${waiting[k]}` : ""}
            </Link>
          ))}
        </nav>
      ) : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Counter label="Ждут экзаменатора" value={dash.free} href={href({ tab: "free" })} />
        <Counter label="Мои без времени" value={dash.mine} href={href({ tab: "mine" })} />
        <Counter label="Мои назначенные" value={dash.mineScheduled} href={href({ tab: "mine" })} />
        <Counter label="Назначено всего" value={dash.scheduled} href={href({ tab: "scheduled" })} />
      </div>
      <TabsRow label="Вкладки">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={href({ tab: t, q: undefined })}
            aria-current={t === tab ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm no-underline",
              t === tab
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {TABS[t]}
          </Link>
        ))}
      </TabsRow>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="dept" value={dept} />
        {lectures ? <input type="hidden" name="kind" value={kind} /> : null}
        <input type="hidden" name="tab" value={tab} />
        <label className="grid gap-1 text-xs text-muted-foreground">
          Поиск
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="Имя, Static, экзамен, экзаменатор"
            className={cn(field, "w-64")}
          />
        </label>
        <button
          type="submit"
          className="h-9 rounded-md bg-secondary px-4 text-sm text-secondary-foreground hover:bg-ink-700"
        >
          Найти
        </button>
        {sp.q ? (
          <Link href={href({ q: undefined })} className="h-9 px-2 text-sm leading-9 text-muted-foreground">
            Сбросить
          </Link>
        ) : null}
      </form>
      <ExamList rows={rows} empty="Записей нет." />
    </>
  );
}
