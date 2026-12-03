"use server";

import { cookies } from "next/headers";
import { PREVIEW_COOKIE, PREVIEW_ROLES } from "./preview";
import { PREVIEW_ENABLED } from "./viewer";

/** Сменить роль локального просмотра. В сборке для Railway ничего не делает. */
export async function setPreviewRole(role: string): Promise<void> {
  if (!PREVIEW_ENABLED) return;
  if (!PREVIEW_ROLES.some((r) => r.id === role)) return;
  (await cookies()).set(PREVIEW_COOKIE, role, { path: "/", sameSite: "lax", httpOnly: true });
}
