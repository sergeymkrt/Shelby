"use server";

import { canOpen } from "@shelby/core/site";
import { deleteEmsSetting, EMS_SETTING, listEmsRoles, setEmsSetting } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { getViewer } from "@/lib/viewer";

export type SaveState = { ok: boolean; message: string } | null;

/** Роль «сотрудник EMS» (Ж2). Только техадминистратор; роль должна быть на сервере EMS. */
export async function saveEmployeeRole(_prev: SaveState, form: FormData): Promise<SaveState> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin"))
    return { ok: false, message: "Менять роли могут только техадминистраторы." };

  const roleId = String(form.get("roleId") ?? "");
  const db = getDb();
  if (roleId === "") {
    await deleteEmsSetting(db, EMS_SETTING.employeeRoleId);
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: "Роль сотрудника снята: кабинет EMS сейчас закрыт всем, кроме техадминистраторов.",
    };
  }
  const role = (await listEmsRoles(db)).find((r) => r.roleId === roleId);
  if (!role)
    return { ok: false, message: "Такой роли нет на сервере EMS. Обновите страницу и выберите снова." };

  await setEmsSetting(db, EMS_SETTING.employeeRoleId, roleId, viewer.discordId);
  revalidatePath("/", "layout");
  return { ok: true, message: `Сохранено: сотрудники EMS — участники с ролью «${role.name}».` };
}
