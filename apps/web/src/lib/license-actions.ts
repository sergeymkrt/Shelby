"use server";

import {
  checkLicenseHolder,
  LICENSE_LIMITS,
  LICENSE_TERM,
  LICENSE_TERM_KEY,
  licenseNumber,
} from "@shelby/core/site";
import {
  getEmsLicense,
  issueEmsLicense,
  notify,
  renewEmsLicense,
  revokeEmsLicense,
  setEmsSetting,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { canLicense, getLicenseTerm } from "./licenses";
import { getViewer } from "./viewer";

export type LicenseResult = { ok: true; message: string; id?: number } | { ok: false; message: string };

const refresh = () => {
  revalidatePath("/ems/licenses");
};

const formatDate = (d: Date) =>
  new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "Europe/Moscow" }).format(d);

/** Выдать лицензию на срок из настройки. Номер — следующий по порядку. */
export async function issueLicense(raw: {
  name: unknown;
  staticId: unknown;
  discordId: unknown;
  note: unknown;
}): Promise<LicenseResult> {
  const viewer = await getViewer();
  if (!viewer.discordId) return { ok: false, message: "Войдите через Discord." };
  const input = checkLicenseHolder(raw);
  if (typeof input === "string") return { ok: false, message: input };
  if (!(await canLicense(viewer, "assign", input.discordId)))
    return {
      ok: false,
      message:
        input.discordId === viewer.discordId
          ? "Себе лицензию выдаёт другой человек."
          : "Лицензии выдают старший состав и руководство.",
    };
  const term = await getLicenseTerm();
  const id = await issueEmsLicense(getDb(), input, term, viewer.discordId);
  if (input.discordId)
    await notify(getDb(), {
      recipients: [input.discordId],
      category: "applications",
      group: "mine_staff",
      tone: "good",
      title: `Выдана лицензия парамедика №${licenseNumber(id)}`,
      body: `Действует ${term} дн. Электронную лицензию можно скачать на сайте.`,
      link: `/ems/licenses/${id}`,
    });
  refresh();
  return { ok: true, id, message: `Выдана лицензия №${licenseNumber(id)} на ${term} дн.` };
}

export async function renewLicense(id: number): Promise<LicenseResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !Number.isSafeInteger(id)) return { ok: false, message: "Нет такой лицензии." };
  const license = await getEmsLicense(getDb(), id);
  if (!license) return { ok: false, message: "Нет такой лицензии." };
  if (!(await canLicense(viewer, "assign", license.holderId)))
    return { ok: false, message: "Продлевают старший состав и руководство; свою — другой человек." };
  const term = await getLicenseTerm();
  const r = await renewEmsLicense(getDb(), id, term, viewer.discordId);
  if (!r.ok)
    return {
      ok: false,
      message: r.reason === "revoked" ? "Отозванную лицензию не продлить." : "Нет такой лицензии.",
    };
  refresh();
  revalidatePath(`/ems/licenses/${id}`);
  return { ok: true, message: `Продлена до ${formatDate(r.expiresAt!)}` };
}

export async function revokeLicense(id: number, reason: unknown): Promise<LicenseResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !Number.isSafeInteger(id)) return { ok: false, message: "Нет такой лицензии." };
  const text = typeof reason === "string" ? reason.trim() : "";
  if (!text || text.length > LICENSE_LIMITS.note)
    return { ok: false, message: `Укажите причину отзыва (до ${LICENSE_LIMITS.note} знаков).` };
  const license = await getEmsLicense(getDb(), id);
  if (!license) return { ok: false, message: "Нет такой лицензии." };
  if (!(await canLicense(viewer, "revoke", license.holderId)))
    return { ok: false, message: "Отзывает лицензию только руководство." };
  const r = await revokeEmsLicense(getDb(), id, text, viewer.discordId);
  if (!r.ok)
    return { ok: false, message: r.reason === "revoked" ? "Лицензия уже отозвана." : "Нет такой лицензии." };
  if (license.holderId)
    await notify(getDb(), {
      recipients: [license.holderId],
      category: "applications",
      group: "mine_staff",
      tone: "bad",
      title: `Лицензия парамедика №${licenseNumber(id)} отозвана`,
      body: `Причина: ${text}`,
      link: `/ems/licenses/${id}`,
    });
  refresh();
  revalidatePath(`/ems/licenses/${id}`);
  return { ok: true, message: "Лицензия отозвана." };
}

/** Срок новых лицензий и продлений, дней. Уже выданные не меняются. */
export async function saveLicenseTerm(days: unknown): Promise<LicenseResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !(await canLicense(viewer, "configure")))
    return { ok: false, message: "Срок лицензии меняют CD/DCD и техадминистратор." };
  const n = typeof days === "string" ? Number(days) : days;
  if (typeof n !== "number" || !Number.isInteger(n) || n < LICENSE_TERM.min || n > LICENSE_TERM.max)
    return { ok: false, message: `Срок — от ${LICENSE_TERM.min} до ${LICENSE_TERM.max} дней.` };
  const old = await getLicenseTerm();
  await setEmsSetting(getDb(), LICENSE_TERM_KEY, n, viewer.discordId);
  await writeEmsAudit(getDb(), {
    actorId: viewer.discordId,
    action: "license.term",
    objectType: "license",
    objectId: null,
    oldValue: old,
    newValue: n,
    summary: `Срок лицензии: ${old} → ${n} дн.`,
  });
  refresh();
  return { ok: true, message: `Срок новых лицензий и продлений — ${n} дн.` };
}
