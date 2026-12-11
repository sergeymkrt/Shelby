"use client";

import {
  EMS_DEPARTMENTS,
  type FormMediaAnswer,
  type FormQuestion,
  PUNISHMENT_EVIDENCE,
  PUNISHMENT_KIND_TITLE,
  PUNISHMENT_KINDS,
  PUNISHMENT_TEXT,
  PUNISHMENT_TRACK_TITLE,
  type PunishmentKind,
  type PunishmentTrack,
  richToPlain,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { confirmAction, useUnsavedGuard } from "@/components/confirm";
import { FileField } from "@/components/forms/form-fill";
import {
  createPunishment,
  issueMass,
  type MassPreviewRow,
  previewMass,
  requestEvidenceUpload,
  resubmitPunishment,
} from "@/lib/punishment-actions";

const control =
  "w-full rounded-md border border-input bg-card px-3 text-[15px] text-foreground placeholder:text-muted-foreground";

export interface EmployeeChoice {
  discordId: string;
  name: string;
  staticId: string | null;
  departments: string[];
  rank: number | null;
  track: PunishmentTrack;
  senior: boolean;
}

export interface ArticleChoice {
  id: number;
  number: string;
  title: string;
  text: string;
}

export interface PunishmentInitial {
  subjectId: string | null;
  subjectName: string;
  staticId: string | null;
  department: string;
  kind: string;
  articleId: number | null;
  reason: string;
  evidence: FormMediaAnswer;
}

const EVIDENCE_Q = {
  id: "evidence",
  title: "Доказательства",
  hint: "",
  required: false,
  showIf: null,
  type: "photo",
  maxFiles: PUNISHMENT_EVIDENCE.files,
  links: true,
  weight: null,
} satisfies FormQuestion;

const articleReason = (a: ArticleChoice) => `${a.number}. ${a.text}`.slice(0, PUNISHMENT_TEXT.reason);

const deptTitle = (d: string) => d || "Без отдела";

/**
 * Г5а «Создать взыскание»: сотрудник из списка → отдел → вид → статья устава (текст статьи
 * подставляется в причину) → причина → доказательства → на одобрение или выдать сразу. mass — несколько
 * сотрудников, с предпросмотром ступени у каждого.
 */
export function PunishmentForm({
  employees,
  articles,
  create,
  issue,
  issueSenior = false,
  mode,
  preset,
  presetDepartment,
  presetArticle,
}: {
  employees: EmployeeChoice[];
  articles: ArticleChoice[];
  /** Отделы, где можно создать проект и выдать сразу ("" — без отдела). */
  create: string[];
  issue: string[];
  /** Выдаёт сразу и старшему составу (CD/DCD); остальным — через одобрение. */
  issueSenior?: boolean;
  mode: { kind: "new" } | { kind: "mass" } | { kind: "resubmit"; id: number; initial: PunishmentInitial };
  /** Сотрудник, выбранный заранее («Создать взыскание» из контроля работы). */
  preset?: string;
  /** Отдел и статья, выбранные заранее («Выдать следующее» из просроченного взыскания). */
  presetDepartment?: string;
  presetArticle?: number | null;
}) {
  const router = useRouter();
  const init = mode.kind === "resubmit" ? mode.initial : null;
  const presetEmployee = mode.kind === "new" ? employees.find((e) => e.discordId === preset) : undefined;
  const presetArticleChoice = mode.kind === "new" ? articles.find((a) => a.id === presetArticle) : undefined;
  const mayPick = (d: string) => create.includes(d) || issue.includes(d);
  const [subjectId, setSubjectId] = useState<string | null>(
    init?.subjectId ?? presetEmployee?.discordId ?? null,
  );
  const [picked, setPicked] = useState<string[]>(() =>
    mode.kind === "mass" && employees.some((e) => e.discordId === preset) ? [preset!] : [],
  );
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState<string>(
    init?.department ??
      (presetDepartment !== undefined && mayPick(presetDepartment) ? presetDepartment : undefined) ??
      presetEmployee?.departments.find(mayPick) ??
      "",
  );
  const [kind, setKind] = useState<PunishmentKind>((init?.kind as PunishmentKind) ?? "strict");
  const [articleId, setArticleId] = useState<number | null>(
    init?.articleId ?? presetArticleChoice?.id ?? null,
  );
  const [articleQuery, setArticleQuery] = useState("");
  const [reason, setReason] = useState(
    init?.reason ?? (presetArticleChoice ? articleReason(presetArticleChoice) : ""),
  );
  const [evidence, setEvidence] = useState<FormMediaAnswer>(init?.evidence ?? { files: [], links: [] });
  const [uploading, setUploading] = useState(0);
  const [preview, setPreview] = useState<MassPreviewRow[] | null>(null);
  const [batchKey] = useState(() => crypto.randomUUID().replace(/-/g, ""));
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const [opened] = useState({ subjectId, picked, reason, articleId, evidence });
  useUnsavedGuard(
    !result?.ok &&
      (uploading > 0 ||
        subjectId !== opened.subjectId ||
        picked !== opened.picked ||
        reason !== opened.reason ||
        articleId !== opened.articleId ||
        evidence !== opened.evidence),
    "Уйти без сохранения? Взыскание не отправлено.",
  );

  const mass = mode.kind === "mass";
  const allowed = useMemo(() => {
    const set = new Set([...create, ...issue]);
    return ["", ...EMS_DEPARTMENTS].filter((d) => set.has(d));
  }, [create, issue]);
  const subject = employees.find((e) => e.discordId === subjectId) ?? null;
  const article = articles.find((a) => a.id === articleId) ?? null;
  const q = search.trim().toLowerCase();
  const found = q
    ? employees.filter((e) => e.name.toLowerCase().includes(q) || (e.staticId ?? "").includes(q)).slice(0, 12)
    : [];
  const aq = articleQuery.trim().toLowerCase();
  const foundArticles = aq
    ? articles
        .filter((a) => a.number.startsWith(aq) || `${a.title} ${a.text}`.toLowerCase().includes(aq))
        .slice(0, 8)
    : [];

  const chooseSubject = (e: EmployeeChoice) => {
    setSubjectId(e.discordId);
    setSearch("");
    const d = e.departments.find((x) => allowed.includes(x));
    if (d !== undefined) setDepartment(d);
  };
  const chooseArticle = (a: ArticleChoice) => {
    const auto = article ? articleReason(article) : "";
    setArticleId(a.id);
    setArticleQuery("");
    if (!reason.trim() || reason === auto) setReason(articleReason(a));
  };

  const payload = () => ({
    subjectId,
    department,
    kind,
    articleId,
    reason,
    evidence,
  });

  // В массовом: кому-то выдаётся сразу, кому-то — только через одобрение.
  const projects = preview?.filter((p) => p.project).length ?? 0;
  const denied = !!preview?.some((p) => p.denied);
  const massAction = !projects
    ? "Выдать"
    : projects === preview?.length
      ? "Отправить на одобрение"
      : "Выдать и отправить на одобрение";

  const submit = async (issueNow: boolean) => {
    if (
      mass &&
      !(await confirmAction(`${massAction}: сотрудников — ${picked.length}?`, {
        action: massAction,
      }))
    )
      return;
    start(async () => {
      if (mass) {
        const r = await issueMass(payload(), picked, batchKey);
        setResult(r);
        if (r.ok) router.push("/ems/work/discipline?tab=registry");
        return;
      }
      const r =
        mode.kind === "resubmit"
          ? await resubmitPunishment(mode.id, payload())
          : await createPunishment(payload(), issueNow);
      setResult(r);
      if (r.ok) router.push(`/ems/work/discipline/${mode.kind === "resubmit" ? mode.id : (r.id ?? "")}`);
    });
  };

  const runPreview = () =>
    start(async () => {
      const r = await previewMass(picked, kind);
      if (typeof r === "string") setResult({ ok: false, message: r });
      else {
        setPreview(r);
        setResult(null);
      }
    });

  const canIssue = issue.includes(department) && (issueSenior || !subject?.senior);
  const canCreate = create.includes(department);

  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <section className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border bg-card p-5">
        <div className="grid gap-2">
          <span className="text-sm font-medium">{mass ? "Сотрудники" : "Сотрудник"}</span>
          {mass ? (
            picked.length ? (
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {picked.map((id) => (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={() => {
                        setPicked((l) => l.filter((x) => x !== id));
                        setPreview(null);
                      }}
                      className="rounded-md border bg-muted px-2.5 py-1 text-sm hover:border-ems-foreground"
                      aria-label="Убрать из списка"
                    >
                      {employees.find((e) => e.discordId === id)?.name ?? id} ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null
          ) : subject ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted px-3 py-2 text-sm">
              <span className="font-medium">{subject.name}</span>
              <span className="text-muted-foreground">
                {[
                  subject.staticId ? `Static ${subject.staticId}` : null,
                  subject.departments.join(", ") || null,
                  subject.rank ? `${subject.rank} ранг` : null,
                  PUNISHMENT_TRACK_TITLE[subject.track],
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <button
                type="button"
                className="ml-auto text-sm text-amber-300 hover:underline"
                onClick={() => setSubjectId(null)}
              >
                Другой
              </button>
            </div>
          ) : null}
          {mass || !subject ? (
            <>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Имя или Static ID"
                className={cn(control, "h-10")}
                aria-label="Поиск сотрудника"
              />
              {found.length ? (
                <ul className="m-0 grid max-h-64 list-none gap-0 overflow-auto rounded-md border p-0">
                  {found.map((e) => (
                    <li key={e.discordId}>
                      <button
                        type="button"
                        onClick={() => {
                          if (mass) {
                            setPicked((l) => (l.includes(e.discordId) ? l : [...l, e.discordId]));
                            setPreview(null);
                            setSearch("");
                          } else chooseSubject(e);
                        }}
                        className="flex w-full justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        <span>{e.name}</span>
                        <span className="text-muted-foreground">
                          {[e.staticId, e.departments.join(", ")].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : q ? (
                <p className="m-0 text-sm text-muted-foreground">Никого не нашли.</p>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {mass ? null : (
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">Отдел взыскания</span>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className={cn(control, "h-10")}
              >
                {allowed.map((d) => (
                  <option key={d} value={d}>
                    {deptTitle(d)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">Вид взыскания</span>
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as PunishmentKind);
                setPreview(null);
              }}
              className={cn(control, "h-10")}
            >
              {PUNISHMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PUNISHMENT_KIND_TITLE[k]}
                </option>
              ))}
            </select>
            {kind === "strict2" ? (
              <span className="text-xs text-muted-foreground">
                Два строгих выговора сразу, каждый отрабатывается отдельно.
              </span>
            ) : null}
          </label>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <span className="text-sm font-medium">Статья устава</span>
          {article ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted px-3 py-2 text-sm">
              <span className="font-medium">{article.number}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {article.title || article.text}
              </span>
              <button
                type="button"
                className="text-sm text-amber-300 hover:underline"
                onClick={() => setArticleId(null)}
              >
                Убрать
              </button>
            </div>
          ) : (
            <>
              <input
                value={articleQuery}
                onChange={(e) => setArticleQuery(e.target.value)}
                placeholder="Номер или текст статьи"
                className={cn(control, "h-10")}
                aria-label="Поиск статьи устава"
              />
              {foundArticles.length ? (
                <ul className="m-0 grid max-h-64 list-none gap-0 overflow-auto rounded-md border p-0">
                  {foundArticles.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => chooseArticle(a)}
                        className="grid w-full gap-0.5 px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        <span className="font-medium">
                          {a.number} {a.title}
                        </span>
                        <span className="line-clamp-2 text-muted-foreground">{richToPlain(a.text)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : aq ? (
                <p className="m-0 text-sm text-muted-foreground">Статья не найдена — можно без статьи.</p>
              ) : (
                <p className="m-0 text-xs text-muted-foreground">
                  После выбора статьи её текст подставится в причину.
                </p>
              )}
            </>
          )}
        </div>

        <label className="grid gap-1.5">
          <span className="text-sm font-medium">Причина</span>
          <textarea
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={PUNISHMENT_TEXT.reason}
            className={cn(control, "resize-y py-2")}
          />
        </label>

        <div className="grid gap-1.5">
          <span className="text-sm font-medium">Доказательства — фото и ссылки</span>
          <FileField
            q={EVIDENCE_Q}
            value={evidence}
            update={(fn) => setEvidence((v) => fn(v))}
            request={(file) => requestEvidenceUpload("photo", file)}
            invalid={false}
            onUploading={(d) => setUploading((n) => n + d)}
          />
        </div>
      </section>

      {mass && preview ? (
        <section className="grid gap-2 rounded-xl border bg-card p-5">
          <h2 className="m-0 text-sm font-medium">Предпросмотр: что выйдет у каждого</h2>
          <ul className="m-0 grid list-none gap-0 divide-y p-0">
            {preview.map((p) => (
              <li key={p.discordId} className="flex justify-between gap-3 py-2 text-sm">
                <span>{p.name}</span>
                <span className="text-muted-foreground">{p.result}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {mass ? (
          <>
            {preview ? (
              <Button
                type="button"
                variant="ems"
                onClick={() => submit(true)}
                disabled={pending || uploading > 0 || denied}
              >
                {massAction} ({picked.length})
              </Button>
            ) : (
              <Button type="button" onClick={runPreview} disabled={pending || !picked.length}>
                Проверить список
              </Button>
            )}
            <span className="text-sm text-muted-foreground">
              {!picked.length
                ? "Сначала добавьте сотрудников."
                : preview
                  ? denied
                    ? "Уберите из списка тех, кому нельзя."
                    : "Проверьте, что выйдет у каждого."
                  : "Сайт покажет, что выйдет у каждого. Отправка — следующим шагом."}
            </span>
          </>
        ) : mode.kind === "resubmit" ? (
          <Button type="button" onClick={() => submit(false)} disabled={pending || uploading > 0}>
            Исправить и отправить снова
          </Button>
        ) : (
          <>
            {canCreate ? (
              <Button
                type="button"
                variant={canIssue ? "secondary" : "default"}
                onClick={() => submit(false)}
                disabled={pending || uploading > 0}
              >
                Отправить на одобрение
              </Button>
            ) : null}
            {canIssue ? (
              <Button
                type="button"
                variant="ems"
                onClick={() => submit(true)}
                disabled={pending || uploading > 0}
              >
                Выдать сразу
              </Button>
            ) : null}
          </>
        )}
        {!mass && subject?.senior && !issueSenior ? (
          <span className="text-sm text-muted-foreground">Старшему составу — после одобрения CD/DCD.</span>
        ) : null}
        {uploading > 0 ? <span className="text-sm text-muted-foreground">Загружаются файлы…</span> : null}
      </div>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`m-0 text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
        >
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
