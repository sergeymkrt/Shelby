import { BarList, DayColumns, PeriodPicker, StatGrid, StatTile } from "@/components/bot/stats";
import { PointsForm } from "@/components/bot/points-form";
import type { loadContractStats, loadPointsStats, loadWarningStats } from "@/lib/bot-stats";

type Member = { discordId: string; name: string };

const control =
  "h-9 w-full rounded-md border border-input bg-muted px-3 text-sm text-foreground disabled:opacity-50";

const when = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("ru-RU", {
        day: "numeric",
        month: "short",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Moscow",
      });
};

/** Фильтры статистики: период ссылками, остальное — формой GET. */
function Filters({
  path,
  view,
  period,
  values,
  selects,
}: {
  path: string;
  view: string;
  period: string;
  values: Record<string, string>;
  selects: { name: string; label: string; options: { value: string; label: string }[] }[];
}) {
  return (
    <div className="grid gap-3 rounded-xl border bg-card p-4">
      <PeriodPicker current={period} base={path} params={{ view, ...values }} />
      <form
        method="get"
        className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] sm:items-end"
      >
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="period" value={period} />
        {selects.map((s) => (
          <label key={s.name} className="grid gap-1 text-sm">
            {s.label}
            <select name={s.name} defaultValue={values[s.name] ?? ""} className={control}>
              <option value="">Все</option>
              {s.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button type="submit" className="h-9 rounded-md border px-4 text-sm">
          Показать
        </button>
      </form>
    </div>
  );
}

const memberOptions = (members: Member[]) => members.map((m) => ({ value: m.discordId, label: m.name }));

export function ContractStatsView({
  stats,
  path,
  period,
  member,
  category,
  members,
  categories,
}: {
  stats: Awaited<ReturnType<typeof loadContractStats>>;
  path: string;
  period: string;
  member: string;
  category: string;
  members: Member[];
  categories: { id: number; name: string }[];
}) {
  const reportsHref = (status: string) => {
    const q = new URLSearchParams({ view: "reports", status, member, category });
    for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
    return `${path}?${q}`;
  };
  return (
    <div className="grid gap-4">
      <Filters
        path={path}
        view="stats"
        period={period}
        values={{ member, category }}
        selects={[
          { name: "member", label: "Участник", options: memberOptions(members) },
          {
            name: "category",
            label: "Категория",
            options: categories.map((c) => ({ value: String(c.id), label: c.name })),
          },
        ]}
      />
      <StatGrid>
        <StatTile label="Подано" value={stats.submitted} hint="По дате подачи." href={reportsHref("")} />
        <StatTile
          label="Ждут проверки"
          value={stats.pending}
          hint="Из поданных за период."
          href={reportsHref("PENDING")}
        />
        <StatTile
          label="Одобрено"
          value={stats.approved}
          hint={`На ${stats.approvedSum}, по дате одобрения.`}
          href={reportsHref("APPROVED")}
        />
        <StatTile
          label="Отклонено"
          value={stats.rejected}
          hint="По дате рассмотрения."
          href={reportsHref("REJECTED")}
        />
        <StatTile
          label="Выплачено"
          value={stats.paidSum}
          hint={`Выплат: ${stats.payouts}, отчётов в них: ${stats.paidReports}. По дате выплаты, каждый отчёт — один раз.`}
          href={`${path}?view=payouts`}
        />
      </StatGrid>
      <div className="grid gap-3 lg:grid-cols-2">
        <BarList
          title="Одобрено по категориям и опциям"
          rows={stats.byOption.map((r) => ({ label: r.label, value: r.sum, text: `${r.sumText} · ${r.n}` }))}
        />
        <BarList
          title="Топ участников по сумме одобренных"
          rows={stats.top.map((r) => ({ label: r.name, value: r.sum, text: `${r.sumText} · ${r.n}` }))}
        />
      </div>
    </div>
  );
}

export function WarningStatsView({
  stats,
  path,
  period,
  from,
  member,
  author,
  members,
}: {
  stats: Awaited<ReturnType<typeof loadWarningStats>>;
  path: string;
  period: string;
  from: Date | null;
  member: string;
  author: string;
  members: Member[];
}) {
  return (
    <div className="grid gap-4">
      <Filters
        path={path}
        view="stats"
        period={period}
        values={{ member, author }}
        selects={[
          { name: "member", label: "Участник", options: memberOptions(members) },
          { name: "author", label: "Кто выдал", options: memberOptions(members) },
        ]}
      />
      <StatGrid>
        <StatTile label="Выдано" value={stats.issued} hint="По дате выдачи." />
        <StatTile label="Активны сейчас" value={stats.active} />
        <StatTile label="Снято вручную" value={stats.removed} hint="По дате снятия." />
        <StatTile label="Истекло" value={stats.expired} hint="Снял бот по сроку." />
      </StatGrid>
      <DayColumns
        from={from}
        title="Выдано по дням (МСК)"
        unit="выг."
        rows={stats.byDay.map((d) => ({ day: d.day, value: d.n }))}
      />
      <div className="grid gap-3 lg:grid-cols-2">
        <BarList title="По причинам" rows={stats.byReason.map((r) => ({ label: r.reason, value: r.n }))} />
        <BarList title="Кто выдавал" rows={stats.byAuthor.map((r) => ({ label: r.name, value: r.n }))} />
      </div>
      {stats.member ? (
        <section className="grid gap-2" aria-labelledby="member-warnings">
          <h3 id="member-warnings" className="m-0 font-display text-base font-semibold">
            Выговоры участника
          </h3>
          {stats.member.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">Выговоров не было.</p>
          ) : (
            <ul className="m-0 grid list-none gap-2 p-0">
              {stats.member.map((w) => (
                <li key={w.id} className="grid gap-1 rounded-lg border p-3 text-sm">
                  <span>
                    <b>#{w.id}</b> · {w.active ? "активен" : "снят"} · {when(w.createdAt)} · выдал {w.author}
                  </span>
                  <span>{w.reason}</span>
                  {w.active && w.expiresAt ? (
                    <span className="text-muted-foreground">Действует до {when(w.expiresAt)}</span>
                  ) : null}
                  {!w.active ? (
                    <span className="text-muted-foreground">
                      Снят {when(w.removedAt)}
                      {w.removedBy ? ` · ${w.removedBy}` : ""}
                      {w.removeReason ? ` · ${w.removeReason}` : ""}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

export function PointsStatsView({
  stats,
  path,
  period,
  from,
  member,
  members,
}: {
  stats: Awaited<ReturnType<typeof loadPointsStats>>;
  path: string;
  period: string;
  from: Date | null;
  member: string;
  members: Member[];
}) {
  const kind = (k: string) => stats.byKind.find((r) => r.kind === k);
  const name = members.find((m) => m.discordId === member)?.name ?? member;
  return (
    <div className="grid gap-4">
      <Filters
        path={path}
        view="stats"
        period={period}
        values={{ member }}
        selects={[{ name: "member", label: "Участник", options: memberOptions(members) }]}
      />
      <StatGrid>
        <StatTile
          label="Средний баланс"
          value={stats.average === null ? null : Math.round(stats.average)}
          hint={`Участников с делом: ${stats.people}.`}
        />
        <StatTile
          label="Ниже порога"
          value={stats.threshold === null ? null : stats.below}
          hint={stats.threshold === null ? "Порог «мало баллов» не задан." : `Порог: ${stats.threshold}.`}
        />
        <StatTile label="Начислено за контракты" value={kind("contract")?.plus ?? 0} hint="За период." />
        <StatTile
          label="Списано за выговоры"
          value={Math.abs(kind("warning")?.minus ?? 0)}
          hint="За период."
        />
        <StatTile
          label="Ручные изменения"
          value={kind("manual")?.n ?? 0}
          hint={`+${kind("manual")?.plus ?? 0} / ${kind("manual")?.minus ?? 0} за период.`}
        />
      </StatGrid>
      <div className="grid gap-3 lg:grid-cols-2">
        <DayColumns
          from={from}
          title="Начислено по дням (МСК)"
          unit="баллов"
          rows={stats.byDay.map((d) => ({ day: d.day, value: d.plus }))}
        />
        <DayColumns
          from={from}
          title="Списано по дням (МСК)"
          unit="баллов"
          rows={stats.byDay.filter((d) => d.minus).map((d) => ({ day: d.day, value: -d.minus }))}
        />
        <BarList
          title="Распределение балансов"
          rows={stats.buckets.map((b) => ({ label: `${b.from}–${b.from + 19}`, value: b.n }))}
          empty="Дел пока нет."
        />
        <BarList
          title="Топ по баллам"
          rows={stats.top.map((r) => ({ label: r.name, value: r.points }))}
          empty="Дел пока нет."
        />
      </div>
      {stats.member ? (
        <section className="grid gap-3 rounded-xl border bg-card p-4" aria-labelledby="member-points">
          <h3 id="member-points" className="m-0 font-display text-base font-semibold">
            {name}: {stats.member.hasProfile ? `${stats.member.points} баллов` : "нет личного дела"}
          </h3>
          {stats.member.hasProfile && stats.member.points !== null ? (
            <PointsForm memberId={member} balance={stats.member.points} />
          ) : null}
          {stats.member.history.length ? (
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1 font-normal">Когда</th>
                  <th className="py-1 font-normal">Тип</th>
                  <th className="py-1 text-right font-normal">Сумма</th>
                  <th className="py-1 text-right font-normal">Стало</th>
                  <th className="py-1 pl-3 font-normal">Кто, причина</th>
                </tr>
              </thead>
              <tbody>
                {stats.member.history.map((h) => (
                  <tr key={h.id} className="border-t align-top">
                    <td className="py-1">{when(h.createdAt)}</td>
                    <td className="py-1">{h.kindText}</td>
                    <td className="py-1 text-right tabular-nums">
                      {h.amount > 0 ? `+${h.amount}` : h.amount}
                    </td>
                    <td className="py-1 text-right tabular-nums">{h.balanceAfter}</td>
                    <td className="py-1 pl-3">
                      {h.author}
                      {h.reason ? ` · ${h.reason}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Операций не было.</p>
          )}
        </section>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          Выберите участника: его баланс, история и ручное начисление, списание или установка.
        </p>
      )}
    </div>
  );
}
