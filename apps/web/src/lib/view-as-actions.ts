"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { VIEW_AS_USER_COOKIE } from "./view-as";
import { getViewer } from "./viewer";

/** Включить или выключить просмотр без прав техадминистратора. Только настоящему техадминистратору. */
export async function setViewAsUser(on: boolean): Promise<void> {
  const viewer = await getViewer();
  if (!viewer.realAdmin) return;
  const jar = await cookies();
  if (on)
    jar.set(VIEW_AS_USER_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600,
    });
  else jar.delete(VIEW_AS_USER_COOKIE);
  revalidatePath("/", "layout");
}
