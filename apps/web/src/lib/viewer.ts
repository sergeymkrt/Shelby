import "server-only";

import { GUEST, type SiteViewer } from "@shelby/core/site";
import { cookies } from "next/headers";
import { PREVIEW_COOKIE, PREVIEW_ROLES, type PreviewRole } from "./preview";

/** Что показываем в Header: ник с сервера EMS и аватар. */
export interface ViewerProfile {
  nick: string;
  initials: string;
  avatarUrl: string | null;
}

export interface Viewer {
  access: SiteViewer;
  profile: ViewerProfile | null;
  /** Роль локального просмотра (только `next dev`), иначе null. */
  preview: PreviewRole | null;
}

/**
 * Просмотр сайта глазами разных ролей — только локально, пока нет входа (этап 1).
 * В сборке для Railway (`next build`, NODE_ENV=production) выключен: все — гости.
 * Убрать вместе с ./preview.ts на этапе 2, когда появится вход через Discord.
 */
export const PREVIEW_ENABLED = process.env.NODE_ENV === "development";

export async function getViewer(): Promise<Viewer> {
  if (!PREVIEW_ENABLED) return { access: GUEST, profile: null, preview: null };
  const value = (await cookies()).get(PREVIEW_COOKIE)?.value;
  const role = PREVIEW_ROLES.find((r) => r.id === value) ?? PREVIEW_ROLES[0]!;
  return { access: role.access, profile: role.profile, preview: role.id };
}
