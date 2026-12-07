import { isExamDepartment } from "@shelby/core/site";
import { listEmsExams } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { ExamList } from "@/components/exams/exam-status";
import { ExamSignupForm } from "@/components/exams/signup-form";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { signUpExam } from "@/lib/exam-actions";
import { allExamRules, examRights, examSignupDepartments } from "@/lib/exams";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Мои экзамены" };

/**
 * Мои экзамены и лекции: запись (экзамен своего отдела, лекция — только IN), текущие записи
 * со временем и каналом, результаты — постоянные ссылки для отчёта на повышение.
 */
export default async function MyExamsPage({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string; kind?: string }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/exams");
  const me = viewer.discordId;
  if (!me || !viewer.actor?.employee)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const sp = await searchParams;
  const db = getDb();
  const [rules, open, done, rights, departments] = await Promise.all([
    allExamRules(),
    listEmsExams(db, { subjectId: me, tab: "open" }),
    listEmsExams(db, { subjectId: me, tab: "archive", limit: 50 }),
    examRights(viewer),
    examSignupDepartments(viewer),
  ]);

  return (
    <>
      <PageHead
        title={page.title}
        lead="Запишитесь — экзаменатор назначит время и голосовой канал, придёт уведомление. Ссылку на сданный экзамен вставьте в отчёт на повышение."
        actions={
          rights.conduct.length ? (
            <Link href="/ems/work/exams" className="text-sm text-amber-300 no-underline hover:underline">
              Принимаю экзамены
            </Link>
          ) : null
        }
      />
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Записаться</h2>
        {departments.length ? (
          <ExamSignupForm
            options={departments.map((d) => ({
              department: d,
              exams: rules[d].exams,
              note: rules[d].note,
            }))}
            initial={{
              department: isExamDepartment(sp.dept) && departments.includes(sp.dept) ? sp.dept : undefined,
              kind: sp.kind === "lecture" ? "lecture" : "exam",
            }}
            signUp={signUpExam}
          />
        ) : (
          <p className="m-0 text-sm text-muted-foreground">В вашем отделе экзаменов нет.</p>
        )}
      </section>
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Текущие записи</h2>
        <ExamList rows={open} showSubject={false} empty="Записей нет." />
      </section>
      {done.length ? (
        <section className="grid gap-3">
          <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">Результаты</h2>
          <ExamList rows={done} showSubject={false} empty="" />
        </section>
      ) : null}
    </>
  );
}
