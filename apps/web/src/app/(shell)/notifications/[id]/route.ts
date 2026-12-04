import { readNotification } from "@shelby/db/site";
import { type NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getViewer } from "@/lib/viewer";

/** Открыть уведомление: отметить прочитанным и перейти к его объекту (или вернуться к списку). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const back = new URL("/notifications", req.url);
  const { discordId } = await getViewer();
  const id = Number((await params).id);
  if (!discordId || !Number.isSafeInteger(id) || id <= 0) return NextResponse.redirect(back, 303);
  const { link } = await readNotification(getDb(), discordId, id);
  // Только свои пути сайта: «//host» и полные адреса не принимаем.
  const target = link && link.startsWith("/") && !link.startsWith("//") ? new URL(link, req.url) : back;
  return NextResponse.redirect(target, 303);
}
