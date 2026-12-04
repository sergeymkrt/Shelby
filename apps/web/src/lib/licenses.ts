import "server-only";

import {
  emsCan,
  LICENSE_STATUS_TITLE,
  LICENSE_TERM_KEY,
  licenseNumber,
  licenseStatus,
  licenseTermDays,
} from "@shelby/core/site";
import { type EmsLicenseRow, getEmsSetting } from "@shelby/db/site";
import { getDb } from "./db";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

type LicenseRight = "assign" | "revoke" | "configure";

/**
 * Права на лицензии (Б5): выдавать и продлевать — старший состав и руководство, отзывать — руководство,
 * срок лицензии — CD/DCD и техадминистратор. Себе — нельзя (жёсткий запрет).
 */
export async function canLicense(viewer: Viewer, right: LicenseRight, holderId: string | null = null) {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  return emsCan(
    viewer.actor,
    { permission: right, object: "licenses", department: null, subjectId: holderId },
    await getGrants(),
  ).allowed;
}

export async function getLicenseTerm(): Promise<number> {
  return licenseTermDays(await getEmsSetting<number>(getDb(), LICENSE_TERM_KEY));
}

const day = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Europe/Moscow",
});

/** Лицензия для карточки и реестра: даты по Москве, статус по датам. */
export function licenseView(l: EmsLicenseRow, now = new Date()) {
  const status = licenseStatus(l, now);
  return {
    id: l.id,
    number: licenseNumber(l.id),
    holderName: l.holderName,
    staticId: l.staticId,
    issuedAt: day.format(l.issuedAt),
    expiresAt: day.format(l.expiresAt),
    status,
    statusTitle: LICENSE_STATUS_TITLE[status],
  };
}
