import {
  ABSENCE_RULES_SCOPE,
  DUTY_RULES_SCOPE,
  type ExamDepartment,
  examKindAllowed,
  examRulesScope,
  PSID_RULES_SCOPE,
  NORM_SCOPE_TITLE,
  type NormScope,
  PROMOTION_TERMS_SCOPE,
  PUNISHMENT_RULES_SCOPE,
  WORK_RULES_SCOPE,
} from "@shelby/core/site";
import { getEmsMemberNames, listEmsNormsVersions } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { AbsenceRulesEditor } from "@/components/norms/absence-rules-editor";
import { ExamRulesEditor } from "@/components/norms/exam-rules-editor";
import { DutyRulesEditor } from "@/components/norms/duty-rules-editor";
import { PsidRulesEditor } from "@/components/norms/psid-rules-editor";
import { PromotionTermsEditor } from "@/components/norms/promotion-terms-editor";
import { NormsEditor } from "@/components/norms/norms-editor";
import { PunishmentRulesEditor } from "@/components/norms/punishment-rules-editor";
import { WorkRulesEditor } from "@/components/norms/work-rules-editor";
import { PageHead } from "@/components/shell/page-head";
import { absenceRights, currentAbsenceRules } from "@/lib/absences";
import { getDb } from "@/lib/db";
import { currentExamRules, examRights } from "@/lib/exams";
import { formatMsk } from "@/lib/format";
import { currentNorms, currentPromotionTerms, editableNormScopes } from "@/lib/norms";
import { pageByPath } from "@/lib/pages";
import { currentPunishmentRules, disciplineRights } from "@/lib/punishments";
import { currentDutyRules, dutyRights } from "@/lib/duty";
import { currentPsidRules, psidRights } from "@/lib/psid-checks";
import { getViewer } from "@/lib/viewer";
import { currentWorkRules, workRights } from "@/lib/work";
import { TabsRow } from "@/components/tabs-row";

export const metadata: Metadata = { title: "Нормативы и правила" };

const scopeParam = (s: NormScope) => s || "common";

/**
 * Ж4 «Нормативы»: набор отдела правит куратор отдела, старший состав и сроки повышения (№78) — руководство;
 * техадминистратор — все. Начинается пустым: числа вписывает куратор (решено 2026-12-04).
 */
export default async function NormsPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/admin/norms");
  const scopes = await editableNormScopes(viewer);
  const discipline = (await disciplineRights(viewer)).configure;
  const absences = (await absenceRights(viewer)).configure;
  const work = (await workRights(viewer)).configure;
  const examDepts = (await examRights(viewer)).configure;
  const psid = (await psidRights(viewer)).configure;
  const duty = (await dutyRights(viewer)).configure;
  if (!scopes.length && !discipline && !absences && !work && !examDepts.length && !psid && !duty)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const asked = (await searchParams).scope;
  const tabs = [
    ...(scopes.includes("") ? ["terms"] : []),
    ...scopes.map(scopeParam),
    ...(discipline ? ["discipline"] : []),
    ...(absences ? ["absences"] : []),
    ...(work ? ["work"] : []),
    ...examDepts.flatMap((d) => [`exam-${d}`, ...(examKindAllowed("lecture", d) ? [`lecture-${d}`] : [])]),
    ...(psid ? ["psid"] : []),
    ...(duty ? ["duty"] : []),
  ];
  const tab = tabs.includes(asked ?? "") ? asked! : tabs[0]!;
  const examTab = /^(exam|lecture)-(.+)$/.exec(tab);
  const examKind = examTab?.[1] === "lecture" ? "lecture" : "exam";
  const examDept = (examTab?.[2] ?? null) as ExamDepartment | null;
  const special =
    tab === "terms" ||
    tab === "discipline" ||
    tab === "absences" ||
    tab === "work" ||
    tab === "psid" ||
    tab === "duty" ||
    examDept !== null;
  const scope = special ? null : (scopes.find((s) => scopeParam(s) === tab) ?? null);
  const db = getDb();
  const [current, terms, punishment, absence, workRules, examRules, psidRules, dutyRules, versions] =
    await Promise.all([
      scope !== null ? currentNorms(scope) : null,
      tab === "terms" ? currentPromotionTerms() : null,
      tab === "discipline" ? currentPunishmentRules() : null,
      tab === "absences" ? currentAbsenceRules() : null,
      tab === "work" ? currentWorkRules() : null,
      examDept ? currentExamRules(examDept, examKind) : null,
      tab === "psid" ? currentPsidRules() : null,
      tab === "duty" ? currentDutyRules() : null,
      listEmsNormsVersions(
        db,
        scope ??
          (examDept
            ? examRulesScope(examDept, examKind)
            : tab === "terms"
              ? PROMOTION_TERMS_SCOPE
              : tab === "psid"
                ? PSID_RULES_SCOPE
                : tab === "duty"
                  ? DUTY_RULES_SCOPE
                  : tab === "absences"
                    ? ABSENCE_RULES_SCOPE
                    : tab === "work"
                      ? WORK_RULES_SCOPE
                      : PUNISHMENT_RULES_SCOPE),
      ),
    ]);
  const version =
    current?.version ??
    terms?.version ??
    punishment?.version ??
    absence?.version ??
    workRules?.version ??
    examRules?.version ??
    psidRules?.version ??
    dutyRules?.version ??
    0;
  const names = await getEmsMemberNames(
    db,
    versions.map((v) => v.authorId),
  );

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        title={page.title}
        lead="Сроки и требования к повышению, недельники, правила разделов. Каждое сохранение — новая версия; отчёт помнит версию, по которой подан."
      />
      {tabs.length > 1 ? (
        <TabsRow label="Наборы нормативов">
          {tabs.map((t) => (
            <Link
              key={t}
              href={`/admin/norms?scope=${t}`}
              aria-current={t === tab ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm no-underline",
                t === tab
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t === "terms"
                ? "Сроки повышения"
                : t === "discipline"
                  ? "Взыскания"
                  : t === "absences"
                    ? "Отсутствия"
                    : t === "work"
                      ? "Контроль работы"
                      : t === "psid"
                        ? "Проверки PSID"
                        : t === "duty"
                          ? "Дежурства"
                          : t.startsWith("exam-")
                            ? `Экзамены ${t.slice(5)}`
                            : t.startsWith("lecture-")
                              ? `Лекции ${t.slice(8)}`
                              : NORM_SCOPE_TITLE(scopes.find((s) => scopeParam(s) === t) ?? "")}
            </Link>
          ))}
        </TabsRow>
      ) : null}
      <p className="m-0 text-sm text-muted-foreground">
        {version
          ? `Действует версия ${version}.`
          : tab === "terms"
            ? "Сроки не меняли: действуют значения по умолчанию."
            : tab === "absences"
              ? "Настройки не меняли: перерыв 15, 30 или 60 минут, лимитов нет."
              : tab === "work"
                ? "Настройки не меняли: срок ответа на запрос работы — 2 часа."
                : tab === "duty"
                  ? "Настройки не меняли: забытое дежурство закрывается через 6 часов."
                  : tab === "psid"
                    ? "Настройки не меняли: фракции LSPD, LSCSD, FIB, SANG, GOV, WN; без постов в канал; напоминание за 30 минут."
                    : examDept
                      ? examKind === "lecture"
                        ? "Своего списка лекций ещё нет: пока показан список экзаменов."
                        : "Список экзаменов пуст: записаться пока нельзя. Вопросы экзаменов сайт не хранит — только названия."
                      : scope === null
                        ? "Настройки не меняли: действуют значения по умолчанию — из устава, п. 8.10."
                        : "Нормативы ещё не заданы: сотрудники видят только ранг и отчёт."}
      </p>
      {scope !== null && current ? (
        <NormsEditor key={`${scope}:${version}`} scope={scope} version={version} initial={current.norms} />
      ) : terms ? (
        <PromotionTermsEditor key={`terms:${version}`} version={version} initial={terms.terms} />
      ) : punishment ? (
        <PunishmentRulesEditor key={`disc:${version}`} version={version} initial={punishment.rules} />
      ) : absence ? (
        <AbsenceRulesEditor key={`abs:${version}`} version={version} initial={absence.rules} />
      ) : workRules ? (
        <WorkRulesEditor key={`work:${version}`} version={version} initial={workRules.rules} />
      ) : examRules && examDept ? (
        <ExamRulesEditor
          key={`${tab}:${version}`}
          department={examDept}
          kind={examKind}
          version={version}
          initial={examRules.rules}
        />
      ) : dutyRules ? (
        <DutyRulesEditor key={`duty:${version}`} version={version} initial={dutyRules.rules} />
      ) : psidRules ? (
        <PsidRulesEditor key={`psid:${version}`} version={version} initial={psidRules.rules} />
      ) : null}
      {versions.length ? (
        <section className="grid gap-2">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">История версий</h2>
          <ol className="m-0 grid list-none gap-1 p-0 text-sm">
            {versions.map((v) => (
              <li key={v.version}>
                <span className="font-mono">v{v.version}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {names.get(v.authorId) ?? v.authorId} · {formatMsk(v.createdAt)} МСК
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
