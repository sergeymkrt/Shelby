import { readNotification } from "@shelby/db/site";
import { getDb } from "@/lib/db";
import { getViewer } from "@/lib/viewer";

/**
 * Адрес относительный: за прокси Railway `req.url` — внутренний (localhost), абсолютный из него уводил с сайта.
 */
const redirectTo = (path: string) => new Response(null, { status: 303, headers: { Location: path } });

/** Открыть уведомление: отметить прочитанным и перейти к его объекту (или вернуться к списку). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const back = "/notifications";
  const { discordId } = await getViewer();
  const id = Number((await params).id);
  if (!discordId || !Number.isSafeInteger(id) || id <= 0) return redirectTo(back);
  const { link } = await readNotification(getDb(), discordId, id);
  // Только свои пути сайта: «//host», «/\host» и полные адреса не принимаем.
  return redirectTo(link && /^\/(?![/\\])/.test(link) ? link : back);
}
