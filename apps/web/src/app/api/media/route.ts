import { randomBytes } from "node:crypto";
import { canOpen } from "@shelby/core/site";
import { getStorage, MEDIA_MAX_BYTES, MEDIA_TYPES } from "@/lib/media";
import { getViewer } from "@/lib/viewer";

/**
 * Загрузка картинки для режима ✎: только техадминистратор, PNG/JPEG/WebP до 5 МБ.
 * Возвращает ключ в бакете (`site/…`); в блок он попадёт, только когда нажмут «Сохранить изменения».
 */
export async function POST(request: Request): Promise<Response> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin"))
    return Response.json({ message: "Загружать картинки может только техадминистратор." }, { status: 403 });
  const storage = getStorage();
  if (!storage)
    return Response.json(
      { message: "Хранилище картинок не настроено (S3_* в apps/web/.env)." },
      { status: 503 },
    );

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ message: "Нет файла." }, { status: 400 });
  const ext = MEDIA_TYPES[file.type];
  if (!ext) return Response.json({ message: "Картинка — PNG, JPEG или WebP." }, { status: 400 });
  if (file.size > MEDIA_MAX_BYTES)
    return Response.json({ message: "Картинка больше 5 МБ." }, { status: 400 });

  const key = `site/${randomBytes(12).toString("hex")}.${ext}`;
  await storage.upload(key, new Uint8Array(await file.arrayBuffer()), file.type);
  return Response.json({ key });
}
