import "server-only";

import { EMS_ENABLED, type EmsDecision, type EmsRightsRequest, emsCan } from "@shelby/core/site";
import { type EmsGrantRow, listEmsGrants } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { getViewer } from "./viewer";

/** Точечные права (Ж2) — один раз на запрос. */
export const getGrants = cache(async (): Promise<EmsGrantRow[]> => listEmsGrants(getDb()));

/**
 * Можно ли тому, кто открыл страницу, это действие. Вызывать на сервере перед каждым действием
 * (Server Action, страница); скрытая кнопка — только удобство.
 */
export async function checkEms(request: EmsRightsRequest): Promise<EmsDecision> {
  if (!EMS_ENABLED) return { allowed: false, by: "default", reason: "Раздел EMS выключен." };
  const viewer = await getViewer();
  if (!viewer.actor) return { allowed: false, by: "default", reason: "Нужно войти." };
  return emsCan(viewer.actor, request, await getGrants());
}
