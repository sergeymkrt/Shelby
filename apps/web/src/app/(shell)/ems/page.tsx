import { emsEntryPath } from "@shelby/core/site";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/viewer";

/** Пункт Header «EMS» (§1.2): без EMS-роли — Б1 «Информация EMS», сотруднику — В1 «Главная EMS». */
export default async function EmsEntry() {
  const { access } = await getViewer();
  redirect(emsEntryPath(access));
}
