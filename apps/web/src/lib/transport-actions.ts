"use server";

import { canOpen } from "@shelby/core/site";
import {
  addVehicle,
  enqueueFamilyBotJob,
  getVehicle,
  setVehicleRoles,
  setVehicleStatus,
  updateVehicle,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getViewer } from "./viewer";

export type VehicleResult = { ok: true; message: string } | { ok: false; message: string };

/** Пределы полей — как в модалке бота (shared/transport.ts). */
const NAME_MAX = 60;
const KIND_MAX = 30;
const PLATE_MAX = 20;
const line = (v: string, max: number) => Array.from(v.replace(/\s+/g, " ").trim()).slice(0, max).join("");

async function admin(): Promise<string | null> {
  const viewer = await getViewer();
  return viewer.discordId && canOpen(viewer.access, "bot-admin") ? viewer.discordId : null;
}

/** После правки: запись в лог «Транспорт» и обновление списка машин в канале — делает бот. */
async function done(actorId: string, action: string, message: string, ok: string): Promise<VehicleResult> {
  await enqueueFamilyBotJob(getDb(), actorId, {
    changes: [],
    effects: ["transport"],
    logs: [{ category: "transport", action, message }],
  });
  revalidatePath("/famq/bot/members");
  return { ok: true, message: ok };
}

/** Добавить машину (id = null) или изменить название, тип, номер. */
export async function saveVehicle(
  id: number | null,
  input: { name: string; kind: string; plate: string },
): Promise<VehicleResult> {
  const actor = await admin();
  if (!actor) return { ok: false, message: "Это могут только администраторы панели бота." };
  const name = line(input.name, NAME_MAX);
  const kind = line(input.kind, KIND_MAX) || null;
  const plate = line(input.plate, PLATE_MAX) || null;
  if (!name) return { ok: false, message: "Название не может быть пустым." };
  const db = getDb();
  const text = name + (kind ? ` (${kind})` : "") + (plate ? `, номер ${plate}` : "");
  if (id === null) {
    await addVehicle(db, { name, kind, plate });
    return done(actor, "vehicle_added", text, `Добавлена: ${name}.`);
  }
  if (!(await updateVehicle(db, id, { name, kind, plate })))
    return { ok: false, message: "Машина не найдена." };
  return done(actor, "vehicle_updated", text, `Сохранено: ${name}.`);
}

/** Кто может брать: роли; пусто — вся семья. */
export async function saveVehicleRoles(id: number, roleIds: string[]): Promise<VehicleResult> {
  const actor = await admin();
  if (!actor) return { ok: false, message: "Это могут только администраторы панели бота." };
  const db = getDb();
  const vehicle = await getVehicle(db, id);
  if (!vehicle || vehicle.status === "DELETED") return { ok: false, message: "Машина не найдена." };
  const ids = [...new Set(roleIds.filter((r) => /^\d{15,20}$/.test(r)))];
  await setVehicleRoles(db, id, ids);
  const who = ids.length ? ids.map((r) => `<@&${r}>`).join(", ") : "вся семья";
  return done(actor, "vehicle_updated", `${vehicle.name}: кто может брать — ${who}`, "Сохранено.");
}

/** В ремонт, из ремонта или удалить. Занятую машину сначала освобождают в Discord (бот пишет брони в ЛС). */
export async function setVehicleState(
  id: number,
  status: "ACTIVE" | "REPAIR" | "DELETED",
): Promise<VehicleResult> {
  const actor = await admin();
  if (!actor) return { ok: false, message: "Это могут только администраторы панели бота." };
  const db = getDb();
  const vehicle = await getVehicle(db, id);
  if (!vehicle || vehicle.status === "DELETED") return { ok: false, message: "Машина не найдена." };
  if (vehicle.bookingId && status !== "ACTIVE")
    return { ok: false, message: "Машина сейчас занята: освободите бронь в Discord, потом повторите." };
  if (!(await setVehicleStatus(db, id, status)))
    return { ok: false, message: "Не получилось: машину только что заняли. Обновите страницу." };
  const [action, text] =
    status === "DELETED"
      ? ["vehicle_deleted", vehicle.name]
      : status === "REPAIR"
        ? ["vehicle_updated", `${vehicle.name}: на ремонте`]
        : ["vehicle_updated", `${vehicle.name}: вернулась из ремонта`];
  return done(actor, action, text, "Сохранено.");
}
