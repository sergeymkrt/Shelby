import { DOC_FILE_KEY, FORM_MEDIA_KEY, SITE_MEDIA_KEY } from "@shelby/core/site";
import { getStorage } from "@/lib/media";

/**
 * Картинка режима ✎ (`site/…`), файл формы (`forms/…`) или документа (`docs/…`): перенаправление на
 * временную подписанную ссылку бакета (бакет закрыт). Ключи файлов форм и документов непредсказуемы и
 * видны только тем, кому видна заявка или документ. `?download=<имя>` — скачать под этим именем.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.map(decodeURIComponent).join("/");
  if (!SITE_MEDIA_KEY.test(key) && !FORM_MEDIA_KEY.test(key) && !DOC_FILE_KEY.test(key))
    return new Response("Нет такого файла", { status: 404 });
  const storage = getStorage();
  if (!storage) return new Response("Хранилище не настроено", { status: 503 });
  const name = new URL(request.url).searchParams.get("download")?.slice(0, 200) || undefined;
  const url = await storage.url(key, 3600, name);
  return new Response(null, {
    status: 302,
    // Ссылка живёт час; браузер помнит перенаправление 50 минут.
    headers: { Location: url, "Cache-Control": "private, max-age=3000" },
  });
}
