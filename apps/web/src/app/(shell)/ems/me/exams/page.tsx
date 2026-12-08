import { isExamDepartment } from "@shelby/core/site";
import { listEmsExams } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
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
 * Мои экзамены и лекции: запись (экзамен своего отдела, лекция — только IN, вкладкой ?kind=lecture; №73),
 * текущие записи со временем и каналом, результаты — постоянные ссылки для отчёта на повышение.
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
  const kind = sp.kind === "lecture" ? "lecture" : "exam";
  const lecture = kind === "lecture";
  const [rules, open, done, rights, departments, anyLecture] = await Promise.all([
    allExamRules(kind),
    listEmsExams(db, { subjectId: me, kind, tab: "open" }),
    listEmsExams(db, { subjectId: me, kind, tab: "archive", limit: 50 }),
    examRights(viewer),
    examSignupDepartments(viewer),
    listEmsExams(db, { subjectId: me, kind: "lecture", limit: 1 }),
  ]);
  // Вкладка лекций — интерну и тому, у кого лекции уже были.
  const tabs = lecture || departments.includes("IN") || anyLecture.length > 0;
  const signup = lecture ? departments.filter((d) => d === "IN") : departments;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { label: "Карьера" },
          { label: lecture ? "Мои лекции" : page.title },
        ]}
        title={lecture ? "Мои лекции" : page.title}
        lead={`Запишитесь — экзаменатор назначит время и голосовой канал, придёт уведомление. Ссылку на ${lecture ? "посещённую лекцию" : "сданный экзамен"} вставьте в отчёт на повышение.`}
        actions={
          rights.conduct.length ? (
            <Link href="/ems/work/exams" className="text-sm text-amber-300 no-underline hover:underline">
              Принимаю экзамены
            </Link>
          ) : null
        }
      />
      {tabs ? (
        <nav aria-label="Экзамены и лекции" className="flex flex-wrap gap-1">
          {(["exam", "lecture"] as const).map((k) => (
            <Link
              key={k}
              href={k === "lecture" ? "/ems/me/exams?kind=lecture" : "/ems/me/exams"}
              aria-current={k === kind ? "page" : undefined}
              className={cn(
                "inline-flex h-8 items-center rounded-full px-3 text-sm no-underline",
                k === kind
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground hover:bg-ink-700",
              )}
            >
              {k === "lecture" ? "Лекции" : "Экзамены"}
            </Link>
          ))}
        </nav>
      ) : null}
      <section className="grid gap-3">
        <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.015em]">
          {lecture ? "Записаться на лекцию" : "Записаться на экзамен"}
        </h2>
        {signup.length ? (
          <ExamSignupForm
            key={kind}
            kind={kind}
            options={signup.map((d) => ({
              department: d,
              exams: rules[d].exams,
              note: rules[d].note,
            }))}
            initial={isExamDepartment(sp.dept) && signup.includes(sp.dept) ? sp.dept : undefined}
            signUp={signUpExam}
          />
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            {lecture ? "Лекции — только для отдела IN." : "В вашем отделе экзаменов нет."}
          </p>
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
