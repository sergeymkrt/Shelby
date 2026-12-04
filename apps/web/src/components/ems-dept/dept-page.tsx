import { type EmsDepartment, holds, isHighStaffOf, isLeadership } from "@shelby/core/site";
import { findPromotionForm, listEmsKbArticles, listPublishedEmsForms } from "@shelby/db/site";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type * as React from "react";
import { EditProvider } from "@/components/content/edit-provider";
import { ERich, EText } from "@/components/content/editable";
import { Denied } from "@/components/denied";
import { ToolForm, ToolPage } from "@/components/ems-home/tool-link";
import { PageHead } from "@/components/shell/page-head";
import { EMS_DEPT_PAGES } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
import { getDb } from "@/lib/db";
import { formatMskDay } from "@/lib/format";
import { canReadKb } from "@/lib/kb";
import { pageByPath } from "@/lib/pages";
import { myPromotion } from "@/lib/ranks";
import { getViewer } from "@/lib/viewer";

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const cardTitle = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

/** Сервисы отделов из ТЗ, которые появятся на следующих этапах. */
const SERVICES: Record<EmsDepartment, { title: string; stage: number }[]> = {
  PM: [{ title: "Экзамены PM: запись, назначение, результаты", stage: 10 }],
  IN: [{ title: "Мои экзамены IN", stage: 10 }],
  DI: [
    { title: "Экзамены IN: запись, назначение, результат", stage: 10 },
    { title: "Отчёты IN и DI по разрешениям", stage: 8 },
  ],
  PSID: [{ title: "Недельный график проверок", stage: 10 }],
  HAD: [
    { title: "Дисциплина: взыскания, отработка, обжалование", stage: 9 },
    { title: "Отпуска и перерывы", stage: 9 },
    { title: "Контроль работы", stage: 9 },
  ],
};

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h2 className={cardTitle}>{title}</h2>
      {children}
    </section>
  );
}

/**
 * Главная отдела (Г1–Г5): об отделе (✎), мой ранг и отчёт на повышение, формы отдела, база знаний и
 * сервисы. Открыта любому сотруднику EMS; формы видят сотрудники отдела, его старший состав и руководство.
 */
export async function DeptPage({ dept, code, name }: { dept: EmsDepartment; code: string; name: string }) {
  const viewer = await getViewer();
  const path = `/ems/${dept.toLowerCase()}`;
  const page = pageByPath(path);
  if (!canReadKb(viewer)) return <Denied page={page} signedIn={viewer.access.signedIn} path={path} />;
  const a = viewer.actor!;
  const member = a.departments.has(dept);
  const own =
    member ||
    isHighStaffOf(a, dept) ||
    holds(a, "curator", dept) ||
    holds(a, "instructor", dept) ||
    isLeadership(a) ||
    a.admin;
  const db = getDb();
  const [content, promotion, promoForm, forms, articles] = await Promise.all([
    loadPageContent(EMS_DEPT_PAGES[dept]!),
    member ? myPromotion(viewer) : null,
    findPromotionForm(db, dept),
    own ? listPublishedEmsForms(db) : [],
    listEmsKbArticles(db, dept),
  ]);
  const choice = promotion?.choices.find((c) => c.track.kind === "department" && c.track.department === dept);
  const deptForms = forms.filter(
    (f) => f.form.department === dept && f.form.id !== promoForm?.id && f.form.reportKind !== "promotion",
  );
  const formKeys = Object.keys(EMS_DEPT_PAGES[dept]!.blocks).filter((k) => k.startsWith("form."));

  return (
    <EditProvider {...content}>
      <PageHead
        crumbs={[{ href: "/ems/home", label: "EMS" }, { label: dept }]}
        overline={code}
        title={dept === name ? `Отдел ${dept}` : `${dept} · ${name}`}
        lead={member ? "Ваш отдел." : undefined}
      />
      <section className={card}>
        <EText k="about.title" as="h2" className={cardTitle} />
        <ERich k="about.body" className="text-muted-foreground" />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {own ? (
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
              {promoForm ? (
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
              {formKeys.map((k) => (
                <ToolForm key={k} k={k} />
              ))}
              {deptForms.map((f) => (
                <ToolPage key={f.form.id} href={`/ems/forms/${f.form.slug}`} label={f.version.title} />
              ))}
            </div>
          </Card>
        ) : null}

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
                    <span className="text-sm text-muted-foreground">{formatMskDay(x.updatedAt)}</span>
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

        <Card title="Сервисы отдела">
          <ul className="m-0 grid list-none gap-2 p-0">
            {SERVICES[dept].map((s) => (
              <li
                key={s.title}
                className="flex items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3 text-sm"
              >
                <span>{s.title}</span>
                <span className="text-muted-foreground">скоро</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </EditProvider>
  );
}
