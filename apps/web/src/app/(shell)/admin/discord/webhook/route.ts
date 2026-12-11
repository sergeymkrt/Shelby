import { canOpen } from "@shelby/core/site";
import { listEmsChannels, saveEmsChannel, writeEmsAudit } from "@shelby/db/site";
import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/db";
import { readEnv } from "@/lib/env";
import { getViewer } from "@/lib/viewer";
import {
  decodeOAuthState,
  exchangeWebhookCode,
  WEBHOOK_OAUTH_COOKIE,
  WEBHOOK_OAUTH_PATH,
} from "@/lib/webhook-oauth";

export const dynamic = "force-dynamic";

function sameState(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Возврат из окна Discord «Подключить канал»: проверить state из cookie, обменять код на вебхук и сохранить канал.
 * Название — как уже записано у канала, иначе введённое в форме, иначе «канал-<ID>».
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const back = (code: string) => {
    // За прокси Railway req.url — внутренний адрес (localhost:8080), поэтому назад — по адресу сайта.
    const res = NextResponse.redirect(
      new URL(`/admin/discord?webhook=${code}#server-channels-h`, readEnv().authUrl),
    );
    res.cookies.set(WEBHOOK_OAUTH_COOKIE, "", { path: WEBHOOK_OAUTH_PATH, maxAge: 0 });
    return res;
  };
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin") || !viewer.discordId) return back("rights");
  const params = req.nextUrl.searchParams;
  const saved = decodeOAuthState((await cookies()).get(WEBHOOK_OAUTH_COOKIE)?.value);
  const state = params.get("state") ?? "";
  if (!saved || !state || !sameState(saved.state, state)) return back("state");
  if (params.get("error")) return back("denied");
  const code = params.get("code");
  if (!code) return back("exchange");

  const result = await exchangeWebhookCode(code);
  if (!result.ok) return back(result.error);
  const hook = result.webhook;
  const db = getDb();
  const known = (await listEmsChannels(db)).find((c) => c.channelId === hook.channelId);
  const name = known?.name || saved.name || `канал-${hook.channelId}`;
  const parentName = saved.parentName ?? known?.parentName ?? null;
  await saveEmsChannel(db, {
    channelId: hook.channelId,
    name,
    type: 0,
    parentName,
    webhook: { id: hook.id, token: hook.token },
  });
  await writeEmsAudit(db, {
    actorId: viewer.discordId,
    action: "channel.add",
    objectType: "outbox",
    objectId: hook.channelId,
    summary: `Канал #${name} подключён через Discord (вебхук «${hook.name}»)`,
  });
  return back("ok");
}
