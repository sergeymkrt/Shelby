import {
  canOpen,
  type EmsDepartment,
  holds,
  isChief,
  needsForm,
  personalTools,
  seesDepartment,
  mskWeekStart,
  WEEK_MS,
} from "@shelby/core/site";
import {
  findPromotionForm,
  listEmsKbArticles,
  listEmsPsidChecks,
  listPsidOccurrences,
  listPublishedEmsForms,
} from "@shelby/db/site";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type * as React from "react";
import { EditProvider } from "@/components/content/edit-provider";
import { ERich, EText } from "@/components/content/editable";
import { Denied } from "@/components/denied";
import { ToolPage } from "@/components/ems-home/tool-link";
import { occKey, PsidWeekGrid } from "@/components/psid/week-grid";
import { PageHead } from "@/components/shell/page-head";
import { EMS_DEPT_PAGES } from "@/content/pages";
import { closedPages } from "@/lib/closed-pages";
import { loadPageContent } from "@/lib/content";
import { getDb } from "@/lib/db";
import { formatMskDay } from "@/lib/format";
import { examRights, examSignupDepartments } from "@/lib/exams";
import { canReadKb, readableKbSections } from "@/lib/kb";
import { navLabel, pageByPath } from "@/lib/pages";
import { psidRights } from "@/lib/psid-checks";
import { myPromotion } from "@/lib/ranks";
import { getViewer } from "@/lib/viewer";

// Своя колонка minmax(0,1fr): длинное название статьи обрезается многоточием, а не выходит из блока (№143).
const card = "grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3 rounded-xl border bg-card p-5";
const cardTitle = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

/** Служебные страницы отдела; видит тот, кому они открыты. */
const SERVICES: Partial<Record<EmsDepartment, string[]>> = {
  DI: ["/ems/work/reports"],
  HAD: ["/ems/work/discipline", "/ems/work/absences", "/ems/work/control", "/ems/work/reports"],
};

/** Экзамены отдела: запись — сотруднику, сервис — тем, кто принимает (экзамены IN ведёт DI). */
function examLinks(
  dept: EmsDepartment,
  signup: readonly string[],
  conduct: readonly string[],
): { href: string; label: string; hint?: string }[] {
  const out: { href: string; label: string; hint?: string }[] = [];
  if ((dept === "PM" || dept === "PSID") && signup.includes(dept))
    out.push({
      href: `/ems/me/exams?dept=${dept}`,
      label: `Запись на экзамен ${dept}`,
      hint: "Мои экзамены",
    });
  if (dept === "IN" && signup.includes(dept)) {
    out.push({
      href: "/ems/me/exams?dept=IN&kind=lecture",
      label: "Запись на лекцию IN",
      hint: "Мои лекции",
    });
    out.push({
      href: "/ems/me/exams?dept=IN",
      label: "Запись на экзамен IN",
      hint: "Мои экзамены и результаты",
    });
  }
  const served = dept === "DI" ? "IN" : dept;
  if (conduct.includes(served))
    out.push({
      href: `/ems/work/exams?dept=${served}`,
      label: dept === "DI" ? "Экзамены IN" : `Экзамены ${dept}`,
      hint: "Записи, назначение, результаты",
    });
  return out;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h2 className={cardTitle}>{title}</h2>
      {children}
    </section>
  );
}

/** Мини-график проверок PSID на этой неделе (видят PSID и руководство). */
async function psidWeek(viewer: Awaited<ReturnType<typeof getViewer>>) {
  if (!(await psidRights(viewer)).view) return null;
  const now = new Date();
  const weekStart = mskWeekStart(now);
  const weekEnd = new Date(weekStart.getTime() + WEEK_MS);
  const db = getDb();
  const [occurrences, checks] = await Promise.all([
    listPsidOccurrences(db, weekStart, weekEnd),
    listEmsPsidChecks(db, weekStart, weekEnd),
  ]);
  return {
    now,
    weekStart,
    occurrences,
    results: new Map(checks.map((c) => [occKey(c.slotId, c.occursAt), c.conducted])),
  };
}

/**
 * Главная отдела (Г1–Г5): об отделе (✎), мой ранг и отчёт на повышение, формы отдела, база знаний и
 * сервисы. Открыта своему отделу, старшему составу HAD и руководству (`seesDepartment`); формы видят те, кому они нужны самим (`needsForm`).
 */
export async function DeptPage({ dept, name }: { dept: EmsDepartment; name: string }) {
  const viewer = await getViewer();
  const path = `/ems/${dept.toLowerCase()}`;
  const page = pageByPath(path);
  if (!canReadKb(viewer) || !viewer.actor || !seesDepartment(viewer.actor, dept))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={path} />;
  const a = viewer.actor;
  const member = a.departments.has(dept);
  // Формы — тем, кому они нужны самим; остальные открытые формы — внизу «Заявлений и услуг».
  const own = !isChief(a) && (member || holds(a, "curator", dept) || holds(a, "instructor", dept));
  const kbOpen = (await readableKbSections(viewer)).includes(dept);
  const db = getDb();
  const [content, promotion, promoForm, forms, articles, exams, psid, signup] = await Promise.all([
    loadPageContent(EMS_DEPT_PAGES[dept]!),
    member ? myPromotion(viewer) : null,
    findPromotionForm(db, dept),
    own ? listPublishedEmsForms(db) : [],
    kbOpen ? listEmsKbArticles(db, dept) : [],
    examRights(viewer),
    dept === "PSID" ? psidWeek(viewer) : null,
    examSignupDepartments(viewer),
  ]);
  const closed = await closedPages(viewer);
  const services = (SERVICES[dept] ?? [])
    .map(pageByPath)
    .filter((x) => canOpen(viewer.access, x.audience) && !closed.includes(x.path));
  const examTools = examLinks(dept, personalTools(a, null).exams ? signup : [], exams.conduct);
  const choice = promotion?.choices.find((c) => c.track.kind === "department" && c.track.department === dept);
  const deptForms = forms.filter(
    (f) =>
      f.form.department === dept &&
      f.form.audience !== "outside" &&
      f.form.reportKind !== "promotion" &&
      (f.form.audience !== "ems" || needsForm(a, f.form, promotion?.rank ?? null)),
  );

  return (
    <EditProvider {...content}>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: dept }]}
        title={dept === name ? `Отдел ${dept}` : `${dept} · ${name}`}
        lead={member ? "Ваш отдел." : undefined}
      />
      <section className={card}>
        <EText k="about.title" as="h2" className={cardTitle} />
        <ERich k="about.body" className="text-muted-foreground" />
      </section>

      {psid ? (
        <section className={card}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={cardTitle}>Проверки на этой неделе</h2>
            <Link
              href="/ems/psid/checks"
              className="inline-flex items-center gap-1 text-sm text-amber-300 no-underline hover:underline"
            >
              Весь график и результаты <ArrowRightIcon aria-hidden className="size-3.5" />
            </Link>
          </div>
          <PsidWeekGrid {...psid} me={viewer.discordId} />
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {own && (member || deptForms.length) ? (
          <Card title="Отчёты и формы">
            <div className="grid gap-2">
              {member ? (
                <ToolPage
                  href="/ems/me/rank"
                  label={
                    promotion?.rank == null
                      ? "Мой ранг: не выдан"
                      : choice?.to
                        ? `Мой ранг: ${promotion.rank} → ${choice.to}`
                        : `Мой ранг: ${promotion.rank}`
                  }
                  hint={
                    choice?.blocked ?? (choice?.to ? "Отчёт на повышение — на странице ранга" : undefined)
                  }
                />
              ) : null}
              {!choice?.to ? null : promoForm ? (
                <ToolPage
                  href={`/ems/forms/${promoForm.slug}`}
                  label={promoForm.title}
                  hint="Отчёт на повышение"
                />
              ) : (
                <div className="rounded-lg border bg-muted px-4 py-3 text-sm text-muted-foreground">
                  Отчёт на повышение {dept} ещё не создан.
                </div>
              )}
              {deptForms.map((f) => (
                <ToolPage key={f.form.id} href={`/ems/forms/${f.form.slug}`} label={f.version.title} />
              ))}
            </div>
          </Card>
        ) : null}

        {kbOpen ? (
          <Card title={`База знаний ${dept}`}>
            {articles.length ? (
              <ul className="m-0 grid list-none gap-0.5 p-0">
                {articles.slice(0, 6).map((x) => (
                  <li key={x.id}>
                    <Link
                      href={`/ems/kb/${x.id}`}
                      className="flex gap-3 rounded-md px-2 py-1.5 text-[15px] text-foreground no-underline hover:bg-accent"
                    >
                      <span className="min-w-0 flex-1 truncate">{x.title}</span>
                      <span className="shrink-0 text-sm text-muted-foreground">
                        {formatMskDay(x.updatedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">Статей пока нет.</p>
            )}
            <Link
              href={`${path}/kb`}
              className="inline-flex items-center gap-1 justify-self-start text-sm text-amber-300 no-underline hover:underline"
            >
              Вся база знаний {dept} <ArrowRightIcon aria-hidden className="size-3.5" />
            </Link>
          </Card>
        ) : null}

        {examTools.length || services.length ? (
          <Card title="Сервисы отдела">
            <div className="grid gap-2">
              {examTools.map((t) => (
                <ToolPage key={t.href} href={t.href} label={t.label} hint={t.hint} />
              ))}
              {services.map((s) => (
                <ToolPage key={s.path} href={s.path} label={navLabel(s)} hint={s.lead} />
              ))}
            </div>
          </Card>
        ) : null}
      </div>
    </EditProvider>
  );
}
