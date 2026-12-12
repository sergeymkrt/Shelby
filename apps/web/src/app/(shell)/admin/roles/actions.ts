"use server";

import {
  canOpen,
  EMS_OBJECT_TITLE,
  EMS_PERMISSION_TITLE,
  type EmsGrant,
  emsMappingError,
  isEmsDepartment,
  isEmsObject,
  isEmsPermission,
  isDiscordId,
  isEmsSiteRole,
} from "@shelby/core/site";
import {
  addEmsGrant,
  addEmsRoleMapping,
  deleteEmsRole,
  getEmsMemberNames,
  listEmsGrants,
  listEmsRoleMap,
  listEmsRoles,
  removeEmsGrant,
  removeEmsRoleMapping,
  saveEmsRole,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { getViewer } from "@/lib/viewer";

export type FormState = { ok: boolean; message: string } | null;

const DENIED: FormState = { ok: false, message: "Менять роли и права могут только техадминистраторы." };

/** Ж2 меняет только техадминистратор: проверка на сервере в каждом действии. */
async function adminId(): Promise<string | null> {
  const viewer = await getViewer();
  return canOpen(viewer.access, "admin") ? viewer.discordId : null;
}

const done = (message: string): FormState => {
  // Роли меняют доступ на всём сайте: меню и страницы пересчитываются.
  revalidatePath("/", "layout");
  return { ok: true, message };
};

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

// ---------------- Роли ----------------

/** Завести или переименовать роль сервера EMS (ID и название из Discord). */
export async function saveDiscordRole(_prev: FormState, form: FormData): Promise<FormState> {
  const by = await adminId();
  if (!by) return DENIED;
  const roleId = field(form, "roleId");
  const name = field(form, "name").replace(/^@/, "");
  if (!isDiscordId(roleId)) return { ok: false, message: "ID роли — 17–20 цифр." };
  if (!name) return { ok: false, message: "Укажите название роли." };
  const db = getDb();
  const before = (await listEmsRoles(db)).find((r) => r.roleId === roleId);
  await saveEmsRole(db, { roleId, name, color: before?.color });
  await writeEmsAudit(db, {
    actorId: by,
    action: before ? "role.rename" : "role.add",
    objectType: "role_map",
    objectId: roleId,
    oldValue: before?.name ?? null,
    newValue: name,
    summary: before ? `Роль Discord «${before.name}» → «${name}»` : `Роль Discord «${name}» добавлена`,
  });
  return done("Роль сохранена.");
}

/** Убрать роль сервера из списка вместе с её ролями сайта и точечными правами (№137). */
export async function deleteDiscordRole(form: FormData): Promise<void> {
  const by = await adminId();
  if (!by) return;
  const roleId = field(form, "roleId");
  if (!isDiscordId(roleId)) return;
  if (await deleteEmsRole(getDb(), roleId, by)) revalidatePath("/", "layout");
}

export async function addRoleMapping(_prev: FormState, form: FormData): Promise<FormState> {
  const by = await adminId();
  if (!by) return DENIED;
  const discordRoleId = field(form, "discordRoleId");
  const siteRole = field(form, "siteRole");
  const department = field(form, "department") || null;

  const role = (await listEmsRoles(getDb())).find((r) => r.roleId === discordRoleId);
  if (!role) return { ok: false, message: "Выберите роль Discord с сервера EMS." };
  if (role.managed) return { ok: false, message: "Роль бота или интеграции нельзя выдать вручную." };
  const error = emsMappingError({ siteRole, department });
  if (error || !isEmsSiteRole(siteRole)) return { ok: false, message: error ?? "Нет такой роли сайта." };

  const added = await addEmsRoleMapping(
    getDb(),
    {
      discordRoleId,
      siteRole,
      department: isEmsDepartment(department) ? department : null,
      roleName: role.name,
    },
    by,
  );
  return added ? done(`Добавлено: «${role.name}».`) : { ok: false, message: "Такая строка уже есть." };
}

export async function removeRoleMapping(form: FormData): Promise<void> {
  const by = await adminId();
  if (!by) return;
  const id = Number(field(form, "id"));
  const db = getDb();
  const row = (await listEmsRoleMap(db)).find((r) => r.id === id);
  if (!row) return;
  const name =
    (await listEmsRoles(db)).find((r) => r.roleId === row.discordRoleId)?.name ?? row.discordRoleId;
  await removeEmsRoleMapping(db, id, name, by);
  revalidatePath("/", "layout");
}

// ---------------- Точечные права ----------------

const SCOPE_TEXT = { own: "в своём отделе", department: "в отделе", all: "во всех отделах" } as const;

async function grantSummary(g: EmsGrant, verb: string): Promise<string> {
  const db = getDb();
  const who =
    g.subject === "role"
      ? `роли «${(await listEmsRoles(db)).find((r) => r.roleId === g.subjectId)?.name ?? g.subjectId}»`
      : ((await getEmsMemberNames(db, [g.subjectId])).get(g.subjectId) ?? g.subjectId);
  const scope = g.scope === "department" ? `${SCOPE_TEXT.department} ${g.department}` : SCOPE_TEXT[g.scope];
  const effect = g.effect === "allow" ? "разрешено" : "запрещено";
  return `${verb} ${who}: ${effect} ${EMS_PERMISSION_TITLE[g.permission]} — ${EMS_OBJECT_TITLE[g.object]}, ${scope}`;
}

export async function addGrant(_prev: FormState, form: FormData): Promise<FormState> {
  const by = await adminId();
  if (!by) return DENIED;
  const subject = field(form, "subject");
  const subjectId = field(form, subject === "role" ? "roleId" : "userId");
  const permission = field(form, "permission");
  const object = field(form, "object");
  const scope = field(form, "scope");
  const department = scope === "department" ? field(form, "department") : "";
  const effect = field(form, "effect");
  const note = field(form, "note");

  if (subject !== "user" && subject !== "role") return { ok: false, message: "Кому: человеку или роли." };
  if (!/^\d{17,20}$/.test(subjectId))
    return { ok: false, message: subject === "role" ? "Выберите роль." : "Discord ID — 17–20 цифр." };
  if (subject === "role" && !(await listEmsRoles(getDb())).some((r) => r.roleId === subjectId))
    return { ok: false, message: "Такой роли нет на сервере EMS." };
  if (!isEmsPermission(permission) || !isEmsObject(object))
    return { ok: false, message: "Выберите действие и объект." };
  if (scope !== "own" && scope !== "department" && scope !== "all")
    return { ok: false, message: "Выберите, где действует право." };
  if (scope === "department" && !isEmsDepartment(department))
    return { ok: false, message: "Выберите отдел." };
  if (effect !== "allow" && effect !== "deny") return { ok: false, message: "Разрешить или запретить?" };

  const grant: EmsGrant = {
    subject,
    subjectId,
    permission,
    object,
    scope,
    department: isEmsDepartment(department) ? department : null,
    effect,
  };
  await addEmsGrant(getDb(), grant, note, await grantSummary(grant, "Точечное право"), by);
  return done("Сохранено.");
}

export async function removeGrant(form: FormData): Promise<void> {
  const by = await adminId();
  if (!by) return;
  const id = Number(field(form, "id"));
  const db = getDb();
  const grant = (await listEmsGrants(db)).find((g) => g.id === id);
  if (!grant) return;
  await removeEmsGrant(db, id, await grantSummary(grant, "Снято точечное право"), by);
  revalidatePath("/", "layout");
}
