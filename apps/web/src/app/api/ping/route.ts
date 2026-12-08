/** Сайт отвечает: проверяет автообновление страниц перед запросом (`components/shell/auto-refresh.tsx`). */
export const dynamic = "force-dynamic";

export function GET() {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
