import { check, ContractError } from "@shelby/core";
import { canOpen } from "@shelby/core/site";
import { payoutFile } from "@/lib/contracts-admin";
import { siteContracts } from "@/lib/site-contracts";
import { getViewer } from "@/lib/viewer";

/** Скачать файл прошлой выплаты: администратор панели бота с правом выплат по контрактам. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return new Response("Нет доступа", { status: 403 });
  const { ctx, actor } = siteContracts(viewer);
  try {
    await check(ctx, actor, "payout");
  } catch (error) {
    if (error instanceof ContractError) return new Response(error.message, { status: 403 });
    throw error;
  }
  const id = Number((await params).id);
  const file = Number.isSafeInteger(id) && id > 0 ? await payoutFile(id) : null;
  if (!file) return new Response("Файла нет", { status: 404 });
  return new Response(file.content, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "no-store",
    },
  });
}
