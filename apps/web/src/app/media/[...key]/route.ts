import { DOC_FILE_KEY, FORM_ARCHIVE_KEY, FORM_MEDIA_KEY, SITE_MEDIA_KEY } from "@shelby/core/site";
import { findEmsDocByFileKey, getEmsMediaOwner } from "@shelby/db/site";
import { getDb } from "@/lib/db";
import { canViewDoc } from "@/lib/docs";
import { getStorage } from "@/lib/media";
import { getViewer } from "@/lib/viewer";

const RAW_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

/**
 * Картинка режима ✎ (`site/…`), файл формы (`forms/…`) или документа (`docs/…`): перенаправление на
 * временную подписанную ссылку бакета (бакет закрыт). `?download=<имя>` — скачать под этим именем, `?raw` — сама картинка.
 * Картинки ✎ открыты всем. Файл документа — тем, кому виден документ (опубликованный — всем). Остальные файлы
 * (заявки, взыскания, замечания, шаблоны) — сотрудникам EMS, техадминистратору и тому, кто файл загрузил:
 * уволенный или чужой по старой ссылке файл больше не откроет.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.map(decodeURIComponent).join("/");
  if (
    !SITE_MEDIA_KEY.test(key) &&
    !FORM_MEDIA_KEY.test(key) &&
    !FORM_ARCHIVE_KEY.test(key) &&
    !DOC_FILE_KEY.test(key)
  )
    return new Response("Нет такого файла", { status: 404 });
  if (!(await mayOpen(key))) return new Response("Нет такого файла", { status: 404 });
  const query = new URL(request.url).searchParams;
  const storage = getStorage();
  if (!storage) return new Response("Хранилище не настроено", { status: 503 });
  // Картинку шаблона документа рисуют на холсте: с адреса бакета браузер не дал бы сохранить лист.
  const type = RAW_TYPES[key.split(".").pop()!];
  if (query.has("raw") && DOC_FILE_KEY.test(key) && type) {
    const file = await fetch(await storage.url(key, 60));
    if (!file.ok) return new Response("Нет такого файла", { status: 404 });
    return new Response(file.body, {
      headers: {
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=86400",
      },
    });
  }
  const name = query.get("download")?.slice(0, 200) || undefined;
  const url = await storage.url(key, 3600, name);
  return new Response(null, {
    status: 302,
    // Ссылка живёт час; браузер помнит перенаправление 50 минут.
    headers: { Location: url, "Cache-Control": "private, max-age=3000" },
  });
}

async function mayOpen(key: string): Promise<boolean> {
  if (SITE_MEDIA_KEY.test(key)) return true;
  const viewer = await getViewer();
  const db = getDb();
  if (DOC_FILE_KEY.test(key)) {
    const doc = await findEmsDocByFileKey(db, key);
    if (doc) return canViewDoc(viewer, doc);
  }
  if (!viewer.discordId) return false;
  if (viewer.access.ems || viewer.access.admin) return true;
  return (await getEmsMediaOwner(db, key)) === viewer.discordId;
}
