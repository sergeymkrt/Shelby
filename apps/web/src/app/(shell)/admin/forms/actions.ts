"use server";

import {
  FORM_AUDIENCES,
  FORM_REPORT_KINDS,
  FORM_RIGHTS_OBJECTS,
  FORM_SLUG,
  isEmsDepartment,
  parseFormSchema,
} from "@shelby/core/site";
import {
  createEmsForm,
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
import { getViewer } from "@/lib/viewer";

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
  if (!viewer.discordId || !(await canConfigureForms(viewer, department)))
    return { ok: false, message: "Формы этого отдела вам править нельзя." };
  const id = await createEmsForm(
    getDb(),
    {
      slug,
      title,
      description: "",
      department,
      audience: "ems",
      rightsObject: "forms",
      reportKind: null,
      anonymous: false,
      channelId: null,
    },
    viewer.discordId,
  );
  if (!id) return { ok: false, message: "Такой адрес уже занят." };
  revalidatePath("/admin/forms");
  redirect(`/admin/forms/${id}`);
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
