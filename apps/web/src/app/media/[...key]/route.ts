import { FORM_MEDIA_KEY, SITE_MEDIA_KEY } from "@shelby/core/site";
import { getStorage } from "@/lib/media";

/**
 * Картинка режима ✎ (`site/…`) или файл формы (`forms/…`): перенаправление на временную подписанную ссылку
 * бакета (бакет закрыт). Ключ файла формы непредсказуем и виден только тем, кому видна заявка.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.map(decodeURIComponent).join("/");
  if (!SITE_MEDIA_KEY.test(key) && !FORM_MEDIA_KEY.test(key))
    return new Response("Нет такого файла", { status: 404 });
  const storage = getStorage();
  if (!storage) return new Response("Хранилище не настроено", { status: 503 });
  const url = await storage.url(key, 3600);
  return new Response(null, {
    status: 302,
    // Ссылка живёт час; браузер помнит перенаправление 50 минут.
    headers: { Location: url, "Cache-Control": "private, max-age=3000" },
  });
}
