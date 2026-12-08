import { QUALIFICATION_FORM_PRESETS } from "@shelby/core/site";
import { getEmsFormBySlug } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { EditProvider } from "@/components/content/edit-provider";
import { ERich, EText } from "@/components/content/editable";
import { Denied } from "@/components/denied";
import { ToolPage } from "@/components/ems-home/tool-link";
import { PageHead } from "@/components/shell/page-head";
import { GrantTherapistForm, RevokeTherapistButton } from "@/components/therapist/therapist-forms";
import { EMS_THERAPIST } from "@/content/pages";
import { examSignupDepartments } from "@/lib/exams";
import { loadPageContent } from "@/lib/content";
import { getDb } from "@/lib/db";
import { formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { employeeOptions } from "@/lib/punishments";
import { grantTherapist, revokeTherapist } from "@/lib/qualification-actions";
import { qualificationRights, therapistRegistry } from "@/lib/qualifications";
import { getViewer } from "@/lib/viewer";
import { RichLine } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Терапевт" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h2 className={h2}>{title}</h2>
      {children}
    </section>
  );
}

/**
 * Д10 «Терапевт»: о квалификации и регламент (✎ — куратор PSID), заявление, экзамен и отчёт, кто
 * терапевт; куратору PSID и CD/DCD — выдача, отзыв, журнал и сверка с ролью Discord.
 */
export default async function TherapistPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/therapist");
  const me = viewer.discordId;
  const rights = await qualificationRights(viewer);
  if (!me || !rights.view) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const db = getDb();
  const [content, registry, forms, people, signup] = await Promise.all([
    loadPageContent(EMS_THERAPIST),
    therapistRegistry(),
    Promise.all(QUALIFICATION_FORM_PRESETS.map((p) => getEmsFormBySlug(db, p.slug))),
    rights.manage ? employeeOptions() : [],
    examSignupDepartments(viewer),
  ]);
  const [application, report] = forms;
  const live = (f: (typeof forms)[number] | undefined) =>
    f && f.publishedVersion && !f.archivedAt ? f : null;
  const mine = registry.active.find((q) => q.userId === me);
  const employees = people
    .filter((p) => p.discordId !== me && !registry.active.some((q) => q.userId === p.discordId))
    .map((p) => ({ discordId: p.discordId, name: p.name, staticId: p.staticId, departments: p.departments }));

  return (
    <EditProvider {...content}>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Карьера" }, { label: page.title }]}
        title="Квалификация «Терапевт»"
        lead={
          mine
            ? `Вы терапевт с ${formatMskDay(mine.grantedAt)}.`
            : "Заявление → устный экзамен → решение куратора PSID."
        }
      />
      <section className={card}>
        <EText k="about.title" as="h2" className={h2} />
        <ERich k="about.body" className="text-muted-foreground" />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Получить и отчитаться">
          <div className="grid gap-2">
            {live(application) ? (
              <ToolPage
                href={`/ems/forms/${application!.slug}`}
                label="Заявление на квалификацию"
                hint="Первый шаг"
              />
            ) : (
              <div className="rounded-lg border bg-muted px-4 py-3 text-sm text-muted-foreground">
                Заявление ещё не создано: его добавляют в конструкторе форм.
              </div>
            )}
            {signup.includes("PSID") ? (
              <ToolPage
                href="/ems/me/exams?dept=PSID"
                label="Запись на устный экзамен"
                hint="Экзамены PSID"
              />
            ) : (
              <div className="rounded-lg border bg-muted px-4 py-3 text-sm text-muted-foreground">
                Запись на устный экзамен откроется, когда подадите заявление.
              </div>
            )}
            {mine && live(report) ? (
              <ToolPage
                href={`/ems/forms/${report!.slug}`}
                label="Отчёт терапевта"
                hint="Проделанная работа"
              />
            ) : null}
          </div>
        </Card>
        <section className={card}>
          <EText k="rules.title" as="h2" className={h2} />
          <ERich k="rules.body" className="text-muted-foreground" />
        </section>
      </div>

      <Card title={`Терапевты (${registry.active.length})`}>
        {registry.active.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {registry.active.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
                <span className={q.userId === me ? "text-amber-300" : undefined}>{q.userName}</span>
                <span className="text-sm text-muted-foreground">с {formatMskDay(q.grantedAt)}</span>
                {q.link ? (
                  <Link href={q.link} className="text-sm text-amber-300 no-underline hover:underline">
                    основание
                  </Link>
                ) : null}
                {rights.manage && q.userId !== me ? (
                  <span className="ml-auto">
                    <RevokeTherapistButton revoke={revokeTherapist.bind(null, q.id)} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Терапевтов на сайте пока нет.</p>
        )}
      </Card>

      {rights.manage ? (
        <>
          <Card title="Выдать квалификацию">
            <GrantTherapistForm employees={employees} grant={grantTherapist} />
          </Card>
          {registry.noRole.length || registry.noRecord.length ? (
            <Card title="Сверка с ролью Discord">
              <p className="m-0 text-sm text-muted-foreground">
                Роль «Терапевт» сайт не выдаёт и не снимает — поправьте её в Discord.
              </p>
              {registry.noRole.length ? (
                <p className="m-0 text-sm">
                  <span className="text-ems-foreground">Нет роли в Discord: </span>
                  {registry.noRole.map((q) => q.userName).join(", ")}
                </p>
              ) : null}
              {registry.noRecord.length ? (
                <p className="m-0 text-sm">
                  <span className="text-ems-foreground">Роль есть, записи на сайте нет: </span>
                  {registry.noRecord.map((r) => r.name).join(", ")}
                </p>
              ) : null}
            </Card>
          ) : null}
          <Card title="Журнал выдачи и отзыва">
            {registry.log.length ? (
              <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
                {registry.log.map((q) => (
                  <li key={q.id} className="flex flex-wrap gap-x-3">
                    <span className="font-mono">{formatMskDay(q.grantedAt)}</span>
                    <span>{q.userName}</span>
                    {q.revokedAt ? (
                      <span className="text-ems-foreground">
                        отозвана {formatMskDay(q.revokedAt)}
                        {q.revokeReason ? `: ${q.revokeReason}` : ""}
                      </span>
                    ) : (
                      <span className="text-success">действует</span>
                    )}
                    {q.comment ? (
                      <span className="text-muted-foreground">
                        <RichLine text={q.comment} />
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">Записей пока нет.</p>
            )}
          </Card>
        </>
      ) : null}
    </EditProvider>
  );
}
