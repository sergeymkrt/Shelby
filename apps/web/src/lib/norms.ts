import "server-only";

import {
  emsCan,
  NORM_SCOPES,
  type NormScope,
  type Norms,
  parseNorms,
  parsePromotionTerms,
  PROMOTION_TERMS_SCOPE,
} from "@shelby/core/site";
import { getEmsNorms, getEmsNormsVersion } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/**
 * Наборы нормативов, которые человек правит (Ж4, §7.4): отдела — куратор отдела, старшего состава — руководство (№78);
 * техадминистратор — все. Право — `configure` на объект `reports`.
 */
export async function editableNormScopes(viewer: Viewer): Promise<NormScope[]> {
  const a = viewer.actor;
  if (!a || !viewer.access.signedIn) return [];
  const grants = await getGrants();
  return NORM_SCOPES.filter(
    (s) => emsCan(a, { permission: "configure", object: "reports", department: s || null }, grants).allowed,
  );
}

/** Общие крайние сроки повышения (№78); не меняли — по умолчанию, версия 0. */
export const currentPromotionTerms = cache(async () => {
  const row = await getEmsNorms(getDb(), PROMOTION_TERMS_SCOPE);
  return { version: row?.version ?? 0, terms: parsePromotionTerms(row?.data) };
});

export interface CurrentNorms {
  version: number;
  norms: Norms;
}

/** Действующие нормативы набора; не задавали — пустые, версия 0. */
export const currentNorms = cache(async (scope: NormScope): Promise<CurrentNorms> => {
  const row = await getEmsNorms(getDb(), scope);
  return { version: row?.version ?? 0, norms: parseNorms(scope, row?.data) };
});

/** Нормативы, по которым подана заявка; версии нет — действующие. */
export async function normsAt(scope: NormScope, version: number | null): Promise<CurrentNorms> {
  if (version === null) return currentNorms(scope);
  const row = await getEmsNormsVersion(getDb(), scope, version);
  return row ? { version, norms: parseNorms(scope, row.data) } : currentNorms(scope);
}
