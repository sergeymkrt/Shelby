"use server";

import {
  FORM_AUDIENCES,
  FORM_REPORT_KINDS,
  FORM_RIGHTS_OBJECTS,
  FORM_SLUG,
  formSlugVariant,
  isEmsDepartment,
  PROMOTION_FORM_PRESETS,
  QUALIFICATION_FORM_PRESETS,
  STAFF_FORM_PRESETS,
  parseFormSchema,
  POSITION_FORM,
  POSITION_QUESTION,
  positionSchemaError,
  trackDepartment,
  WEEKLY_FORM_PRESETS,
} from "@shelby/core/site";
import {
  cloneEmsForm,
  countEmsFormSubmissions,
  createEmsForm,
  createPublishedEmsForm,
  deleteEmsForm,
  type EmsFormSettings,
  getEmsForm,
  listEmsChannels,
  publishEmsForm,
  saveEmsFormDraft,
  setEmsFormArchived,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { canConfigureForms } from "@/lib/form-builder";
import { getStorage } from "@/lib/media";
import { getPositionForm } from "@/lib/personnel";
import { getViewer } from "@/lib/viewer";

/** Создать с этим адресом; составленный сайтом и занятый — с номером: …-2, …-3. */
async function withSlug<T>(slug: string, auto: boolean, create: (slug: string) => Promise<T>): Promise<T> {
  let id = await create(slug);
  for (let n = 2; auto && !id && n <= 20; n++) id = await create(formSlugVariant(slug, n));
  return id;
}

export type CreateState = { ok: false; message: string } | null;

/** Новая форма: название, адрес латиницей, отдел. Дальше — редактор формы. */
export async function createForm(_prev: CreateState, data: FormData): Promise<CreateState> {
  const viewer = await getViewer();
  const title = String(data.get("title") ?? "")
    .trim()
    .slice(0, 200);
  const slug = String(data.get("slug") ?? "")
    .trim()
    .toLowerCase();
  const department = String(data.get("department") ?? "");
  if (!title) return { ok: false, message: "Напишите название формы." };
  if (!FORM_SLUG.test(slug)) return { ok: false, message: "Адрес — латиница, цифры и дефис, от 2 символов." };
  if (department && !isEmsDepartment(department)) return { ok: false, message: "Нет такого отдела." };
  const me = viewer.discordId;
  if (!me || !(await canConfigureForms(viewer, department)))
    return { ok: false, message: "Формы этого отдела вам править нельзя." };
  const id = await withSlug(slug, data.get("auto") === "1", (free) =>
    createEmsForm(
      getDb(),
      {
        slug: free,
        title,
        description: "",
        department,
        audience: "ems",
        rightsObject: "forms",
        reportKind: null,
        anonymous: false,
        channelId: null,
      },
      me,
    ),
  );
  if (!id) return { ok: false, message: "Такой адрес уже занят." };
  revalidatePath("/admin/forms");
  redirect(`/admin/forms/${id}`);
}

/**
 * Анкета на вакансии (№86): открыть в конструкторе, а если её ещё нет — создать черновик с общими вопросами
 * (№89). Анкете, где есть только выбор вакансии, общие вопросы дописываются в черновик.
 */
export async function openPositionForm(): Promise<void> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !(await canConfigureForms(viewer, ""))) redirect("/ems/vacancies");
  const db = getDb();
  const form = await getPositionForm();
  let id = form?.id ?? null;
  if (form) {
    const { questions } = parseFormSchema(JSON.parse(form.draft)).schema;
    if (questions.length === 1 && questions[0]!.id === POSITION_QUESTION)
      await saveEmsFormDraft(
        db,
        form.id,
        {
          title: form.title,
          description: form.description,
          department: form.department,
          audience: form.audience,
          rightsObject: form.rightsObject,
          staffKind: form.staffKind,
          reportKind: form.reportKind,
          anonymous: form.anonymous,
          channelId: form.channelId,
          draft: JSON.stringify(POSITION_FORM.schema),
        },
        form.draftRevision,
        me,
      );
  }
  if (!id) {
    id = await withSlug(POSITION_FORM.slug, true, (slug) =>
      createEmsForm(
        db,
        {
          slug,
          title: POSITION_FORM.title,
          description: "",
          department: "",
          audience: "ems",
          rightsObject: "staff",
          staffKind: "position",
          reportKind: null,
          anonymous: false,
          channelId: null,
          draft: JSON.stringify(POSITION_FORM.schema),
        },
        me,
      ),
    );
    revalidatePath("/admin/forms");
    revalidatePath("/ems/vacancies");
  }
  redirect(id ? `/admin/forms/${id}` : "/admin/forms");
}

export type PresetState = { ok: boolean; message: string } | null;

/**
 * Стандартные формы повышения (PM, IN, DI, PSID, HAD, High Staff) — сразу опубликованные. Создаются
 * только те, которых ещё нет (по адресу), и только отделов, чьи формы человек вправе править.
 */
/**
 * Стандартные формы из ТЗ (Приложение А): повышения, недельники или «Терапевт» (заявления отдела PSID —
 * их рассматривает куратор PSID) — сразу опубликованы.
 */
async function createPresetForms(
  kind: "promotion" | "weekly" | "qualification" | "staff",
): Promise<PresetState> {
  const viewer = await getViewer();
  if (!viewer.discordId) return { ok: false, message: "Войдите через Discord." };
  const presets =
    kind === "promotion"
      ? PROMOTION_FORM_PRESETS.map((p) => ({ ...p, department: trackDepartment(p.track) }))
      : kind === "weekly"
        ? WEEKLY_FORM_PRESETS
        : kind === "qualification"
          ? QUALIFICATION_FORM_PRESETS
          : STAFF_FORM_PRESETS.map((p) => ({ ...p, department: "" }));
  const created: string[] = [];
  let skipped = 0;
  for (const p of presets) {
    if (!(await canConfigureForms(viewer, p.department))) continue;
    const id = await createPublishedEmsForm(
      getDb(),
      {
        slug: p.slug,
        title: p.title,
        description: p.description,
        department: p.department,
        audience: "ems",
        rightsObject: kind === "qualification" ? "forms" : kind === "staff" ? "staff" : "reports",
        reportKind: kind === "qualification" || kind === "staff" ? null : kind,
        staffKind: "kind" in p && typeof p.kind === "string" ? p.kind : null,
        anonymous: false,
        channelId: null,
      },
      JSON.stringify(p.schema),
      viewer.discordId,
    );
    if (id) created.push(p.title);
    else skipped++;
  }
  revalidatePath("/admin/forms");
  if (!created.length)
    return {
      ok: false,
      message: skipped ? "Все стандартные формы уже созданы." : "Формы этих отделов вам править нельзя.",
    };
  return {
    ok: true,
    message: `Созданы и опубликованы: ${created.join(", ")}.${skipped ? ` Уже были: ${skipped}.` : ""} Канал Discord выберите в каждой форме.`,
  };
}

export async function createPromotionForms(_prev: PresetState, _data: FormData): Promise<PresetState> {
  return createPresetForms("promotion");
}

export async function createQualificationForms(_prev: PresetState, _data: FormData): Promise<PresetState> {
  return createPresetForms("qualification");
}

export async function createStaffForms(_prev: PresetState, _data: FormData): Promise<PresetState> {
  return createPresetForms("staff");
}

export async function createWeeklyForms(_prev: PresetState, _data: FormData): Promise<PresetState> {
  return createPresetForms("weekly");
}

export interface BuilderSettings {
  title: string;
  description: string;
  department: string;
  audience: string;
  rightsObject: string;
  reportKind: string | null;
  anonymous: boolean;
  channelId: string | null;
}

export type SaveResult =
  | { ok: true; revision: number; errors: string[]; message: string }
  | { ok: false; message: string; errors?: string[] };

async function checkSettings(s: BuilderSettings): Promise<string | EmsFormSettings> {
  const title = s.title.trim().slice(0, 200);
  if (!title) return "Напишите название формы.";
  if (s.department && !isEmsDepartment(s.department)) return "Нет такого отдела.";
  if (!(FORM_AUDIENCES as readonly string[]).includes(s.audience)) return "Кто подаёт — выберите из списка.";
  if (!(FORM_RIGHTS_OBJECTS as readonly string[]).includes(s.rightsObject))
    return "Вид формы — выберите из списка.";
  const reportKind = s.rightsObject === "reports" ? s.reportKind : null;
  if (s.rightsObject === "reports" && !(FORM_REPORT_KINDS as readonly string[]).includes(reportKind ?? ""))
    return "Для отчёта выберите: на повышение или недельный.";
  if (s.channelId && !(await listEmsChannels(getDb())).some((c) => c.channelId === s.channelId))
    return "Такого канала нет на сервере EMS.";
  return {
    title,
    description: s.description.trim().slice(0, 1000),
    department: s.department,
    audience: s.audience,
    rightsObject: s.rightsObject,
    reportKind,
    anonymous: s.anonymous,
    channelId: s.channelId || null,
  };
}

/** Сохранить черновик формы. Ошибки схемы не мешают сохранить, но мешают опубликовать. */
export async function saveForm(
  id: number,
  revision: number,
  settings: BuilderSettings,
  draft: unknown,
): Promise<SaveResult> {
  const viewer = await getViewer();
  const form = await getEmsForm(getDb(), id);
  if (!form || !viewer.discordId) return { ok: false, message: "Форма не найдена." };
  if (
    !(await canConfigureForms(viewer, form.department)) ||
    !(await canConfigureForms(viewer, settings.department))
  )
    return { ok: false, message: "Формы этого отдела вам править нельзя." };
  const checked = await checkSettings(settings);
  if (typeof checked === "string") return { ok: false, message: checked };
  const { schema, errors } = parseFormSchema(draft);
  const r = await saveEmsFormDraft(
    getDb(),
    id,
    { ...checked, draft: JSON.stringify(schema) },
    revision,
    viewer.discordId,
  );
  if (!r.ok) return { ok: false, message: "Форму за это время сохранил кто-то другой. Обновите страницу." };
  revalidatePath(`/admin/forms/${id}`);
  revalidatePath("/admin/forms");
  return { ok: true, revision: r.revision, errors, message: "Черновик сохранён." };
}

/** Опубликовать сохранённый черновик новой версией (Ж3): старые заявки остаются на своих версиях. */
export async function publishForm(id: number, revision: number): Promise<SaveResult> {
  const viewer = await getViewer();
  const form = await getEmsForm(getDb(), id);
  if (!form || !viewer.discordId) return { ok: false, message: "Форма не найдена." };
  if (!(await canConfigureForms(viewer, form.department)))
    return { ok: false, message: "Формы этого отдела вам править нельзя." };
  const { schema, errors } = parseFormSchema(JSON.parse(form.draft));
  if (errors.length) return { ok: false, message: "Исправьте ошибки, потом публикуйте.", errors };
  const broken = form.staffKind === "position" ? positionSchemaError(schema) : null;
  if (broken) return { ok: false, message: broken };
  const version = await publishEmsForm(getDb(), id, revision, JSON.stringify(schema), viewer.discordId);
  if (!version) return { ok: false, message: "Форму за это время изменили. Обновите страницу." };
  revalidatePath(`/admin/forms/${id}`);
  revalidatePath("/admin/forms");
  revalidatePath("/ems/forms");
  return { ok: true, revision, errors: [], message: `Опубликована версия ${version}.` };
}

/** Снять форму с подачи или вернуть. */
export async function archiveForm(id: number, archived: boolean): Promise<SaveResult> {
  const viewer = await getViewer();
  const form = await getEmsForm(getDb(), id);
  if (!form || !viewer.discordId) return { ok: false, message: "Форма не найдена." };
  if (!(await canConfigureForms(viewer, form.department)))
    return { ok: false, message: "Формы этого отдела вам править нельзя." };
  await setEmsFormArchived(getDb(), id, archived, viewer.discordId);
  revalidatePath(`/admin/forms/${id}`);
  revalidatePath("/admin/forms");
  revalidatePath("/ems/forms");
  return {
    ok: true,
    revision: form.draftRevision,
    errors: [],
    message: archived ? "Форма снята с подачи." : "Форма снова принимает заявки.",
  };
}

export type FormActionState = { ok: false; message: string } | null;

/** Копия формы (Ж3): новые название, адрес и отдел; править нужно уметь и исходную, и отдел копии. */
export async function cloneForm(
  sourceId: number,
  _prev: FormActionState,
  data: FormData,
): Promise<FormActionState> {
  const viewer = await getViewer();
  const source = await getEmsForm(getDb(), sourceId);
  if (!source || !viewer.discordId) return { ok: false, message: "Форма не найдена." };
  const title = String(data.get("title") ?? "")
    .trim()
    .slice(0, 200);
  const slug = String(data.get("slug") ?? "")
    .trim()
    .toLowerCase();
  const department = String(data.get("department") ?? "");
  if (!title) return { ok: false, message: "Напишите название копии." };
  if (!FORM_SLUG.test(slug)) return { ok: false, message: "Адрес — латиница, цифры и дефис, от 2 символов." };
  if (department && !isEmsDepartment(department)) return { ok: false, message: "Нет такого отдела." };
  if (!(await canConfigureForms(viewer, source.department)) || !(await canConfigureForms(viewer, department)))
    return { ok: false, message: "Формы этого отдела вам править нельзя." };
  const me = viewer.discordId;
  const id = await withSlug(slug, data.get("auto") === "1", (free) =>
    cloneEmsForm(getDb(), sourceId, { slug: free, title, department }, me),
  );
  if (!id) return { ok: false, message: "Такой адрес уже занят." };
  revalidatePath("/admin/forms");
  redirect(`/admin/forms/${id}`);
}

/**
 * Удалить форму. Без заявок — тот, кто правит формы её отдела. С заявками — только техадминистратор и
 * только с названием формы для подтверждения: удаляются заявки, история, файлы и уведомления по ним.
 */
export async function deleteForm(
  id: number,
  _prev: FormActionState,
  data: FormData,
): Promise<FormActionState> {
  const viewer = await getViewer();
  const db = getDb();
  const form = await getEmsForm(db, id);
  if (!form || !viewer.discordId) return { ok: false, message: "Форма не найдена." };
  if (!(await canConfigureForms(viewer, form.department)))
    return { ok: false, message: "Формы этого отдела вам править нельзя." };
  const submissions = await countEmsFormSubmissions(db, id);
  if (submissions > 0) {
    if (!viewer.access.admin)
      return { ok: false, message: "По форме есть заявки: удалить её может только техадминистратор." };
    if (String(data.get("confirm") ?? "").trim() !== form.title.trim())
      return { ok: false, message: "Название для подтверждения не совпадает." };
  }
  const result = await deleteEmsForm(db, id, viewer.discordId);
  if (!result) return { ok: false, message: "Форма уже удалена." };
  const storage = getStorage();
  if (storage) await Promise.allSettled(result.mediaKeys.map((key) => storage.delete(key)));
  revalidatePath("/admin/forms");
  revalidatePath("/ems/forms");
  redirect("/admin/forms");
}
