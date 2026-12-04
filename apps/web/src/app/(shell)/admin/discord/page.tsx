import { canOpen, type OutboxMessage } from "@shelby/core/site";
import { getEmsMemberNames, listOutbox, outboxStats } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { EmptyState } from "@shelby/ui/empty-state";
import { SendIcon } from "lucide-react";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { retryDelivery } from "./actions";

export const metadata: Metadata = { title: "Discord" };

const STATUS = {
  pending: { label: "Ждут отправки", tone: "text-foreground" },
  sending: { label: "Отправляются", tone: "text-foreground" },
  failed: { label: "Не доставлены", tone: "text-ems-foreground" },
  sent: { label: "Доставлены", tone: "text-success" },
} as const;
type Status = keyof typeof STATUS;

/** Заголовок сообщения для списка: заголовок embed или начало текста. */
function subject(payload: string): string {
  try {
    const m = JSON.parse(payload) as OutboxMessage;
    return m.embeds?.[0]?.title ?? m.content?.slice(0, 120) ?? "—";
  } catch {
    return "—";
  }
}

/**
 * Ж5 «Discord», этап 4 — очередь доставки: всё, что сайт пишет в Discord, ставится в очередь, а бот EMS
 * отправляет. Здесь видно, что застряло, и недоставленное можно отправить ещё раз. Каналы и шаблоны
 * embed появятся вместе с формами.
 */
export default async function DiscordPage() {
  const viewer = await getViewer();
  const page = pageByPath("/admin/discord");
  if (!canOpen(viewer.access, "admin")) {
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  }
  const db = getDb();
  const [stats, rows] = await Promise.all([
    outboxStats(db),
    listOutbox(db, ["failed", "pending", "sending"], 100),
  ]);
  const names = await getEmsMemberNames(
    db,
    rows.filter((r) => r.kind === "dm").map((r) => r.target),
  );

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        overline="Ж5"
        title={page.title}
        lead="Очередь сообщений в Discord: сайт ставит их сюда, бот EMS отправляет. Недоставленные можно повторить."
      />

      <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(Object.keys(STATUS) as Status[]).map((s) => (
          <div key={s} className="grid gap-1 rounded-xl border bg-card px-5 py-4">
            <dt className="text-xs text-muted-foreground">{STATUS[s].label}</dt>
            <dd className={`m-0 font-mono text-2xl font-semibold ${stats[s] ? STATUS[s].tone : ""}`}>
              {stats[s]}
            </dd>
          </div>
        ))}
      </dl>

      {rows.length ? (
        <section className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="h-10 px-4 font-medium">Создано</th>
                <th className="h-10 px-4 font-medium">Кому</th>
                <th className="h-10 px-4 font-medium">Сообщение</th>
                <th className="h-10 px-4 font-medium">Состояние</th>
                <th className="h-10 px-4" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const status = (r.status in STATUS ? r.status : "pending") as Status;
                return (
                  <tr key={r.id} className="border-b align-top last:border-0">
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-muted-foreground">
                      {formatMsk(r.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      {r.kind === "dm" ? (names.get(r.target) ?? "Личные сообщения") : "Канал"}
                      <span className="block font-mono text-xs text-muted-foreground">{r.target}</span>
                    </td>
                    <td className="px-4 py-3">{subject(r.payload)}</td>
                    <td className="px-4 py-3">
                      <span className={STATUS[status].tone}>{STATUS[status].label}</span>
                      <span className="block text-xs text-muted-foreground">
                        Попыток: {r.attempts}
                        {status === "pending" && r.attempts
                          ? ` · следующая ${formatMsk(r.nextAttemptAt)}`
                          : ""}
                      </span>
                      {r.lastError ? (
                        <span className="block max-w-[48ch] font-mono text-xs break-words text-muted-foreground">
                          {r.lastError}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {status === "failed" ? (
                        <form action={retryDelivery}>
                          <input type="hidden" name="id" value={r.id} />
                          <Button type="submit" size="sm" variant="secondary">
                            Повторить
                          </Button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : (
        <EmptyState icon={<SendIcon strokeWidth={1.75} />} title="Очередь пуста">
          Всё доставлено. Если сообщения не уходят, проверьте, что бот EMS запущен.
        </EmptyState>
      )}
    </>
  );
}
