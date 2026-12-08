import { mskWeekStart, slotText, WEEK_MS } from "@shelby/core/site";
import {
  listEmsPsidChecks,
  listEmsPsidSlots,
  listPendingPsidChecks,
  listPsidOccurrences,
  parseParticipants,
} from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { EvidenceView } from "@/components/discipline/evidence-view";
import { PsidResultForm, PsidSlotAdd, PsidSlotEdit } from "@/components/psid/psid-forms";
import { occKey, PsidWeekGrid } from "@/components/psid/week-grid";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk, formatMskDay } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { deletePsidSlot, recordPsidCheck, savePsidSlot } from "@/lib/psid-actions";
import { currentPsidRules, psidPeople, psidRights } from "@/lib/psid-checks";
import { getViewer } from "@/lib/viewer";
import { RichLine, RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "График проверок PSID" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const DAY_MS = 24 * 3_600_000;

/**
 * Недельный график проверок PSID (Г4, Q10): неделя по дням, отметка результата (ответственный,
 * HighStaff и куратор PSID, ACD), правка графика (куратор PSID), результаты за 30 дней.
 */
export default async function PsidChecksPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/psid/checks");
  const me = viewer.discordId;
  const rights = await psidRights(viewer);
  if (!me || !rights.view)
    return (
      <Denied
        page={page}
        signedIn={viewer.access.signedIn}
        path={page.path}
        reason="Раздел открыт отделу PSID и руководству."
      />
    );
  const w = Math.max(-8, Math.min(4, Number.parseInt((await searchParams).w ?? "0", 10) || 0));
  const now = new Date();
  const weekStart = new Date(mskWeekStart(now).getTime() + w * WEEK_MS);
  const weekEnd = new Date(weekStart.getTime() + WEEK_MS);
  const db = getDb();
  const [{ rules }, slots, week, pending, recent, people] = await Promise.all([
    currentPsidRules(),
    listEmsPsidSlots(db),
    listPsidOccurrences(db, weekStart, weekEnd),
    listPendingPsidChecks(db, now),
    listEmsPsidChecks(db, new Date(Math.min(weekStart.getTime(), now.getTime() - 30 * DAY_MS)), now),
    psidPeople(),
  ]);
  const results = new Map(recent.map((c) => [occKey(c.slotId, c.occursAt), c.conducted]));
  const mine = pending.filter((o) => rights.recordAny || o.slot.responsibleId === me);
  const shown = recent.filter((c) => c.occursAt.getTime() >= now.getTime() - 30 * DAY_MS);
  const range = `${formatMskDay(weekStart).slice(0, 5)} – ${formatMskDay(new Date(weekEnd.getTime() - 1)).slice(0, 5)}`;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { href: "/ems/psid", label: "PSID" },
          { label: "График проверок" },
        ]}
        title={page.title}
        lead="Проверка повторяется каждую неделю, пока её не изменят. Время — МСК."
        actions={
          rights.configure ? (
            <Link
              href="/admin/norms?scope=psid"
              className="text-sm text-amber-300 no-underline hover:underline"
            >
              Настройки
            </Link>
          ) : null
        }
      />
      {rules.note ? <RichText text={rules.note} className="text-muted-foreground" /> : null}

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={h2}>{w === 0 ? "Эта неделя" : `Неделя ${range}`}</h2>
          <nav aria-label="Недели" className="flex items-center gap-3 text-sm">
            <Link href={`?w=${w - 1}`} className="text-amber-300 no-underline hover:underline">
              ← Раньше
            </Link>
            {w !== 0 ? (
              <Link href="?" className="text-amber-300 no-underline hover:underline">
                Сейчас
              </Link>
            ) : (
              <span className="font-mono text-muted-foreground">{range}</span>
            )}
            <Link href={`?w=${w + 1}`} className="text-amber-300 no-underline hover:underline">
              Позже →
            </Link>
          </nav>
        </div>
        <PsidWeekGrid weekStart={weekStart} occurrences={week} results={results} now={now} me={me} />
        {!slots.length ? (
          <p className="m-0 text-sm text-muted-foreground">
            График пуст{rights.configure ? ": добавьте первую проверку ниже." : "."}
          </p>
        ) : null}
      </section>

      {mine.length ? (
        <section className={card}>
          <h2 className={h2}>Отметить результат</h2>
          <p className="m-0 text-sm text-muted-foreground">
            Прошедшие проверки без отметки за 14 дней. «Проведена» — с доказательствами, «Не проведена» — с
            причиной.
          </p>
          <ul className="m-0 grid list-none gap-3 p-0">
            {mine.map((o) => (
              <li
                key={occKey(o.slot.id, o.at)}
                className="grid gap-2 border-t pt-3 first:border-t-0 first:pt-0"
              >
                <div className="flex flex-wrap items-baseline gap-x-3 text-[15px]">
                  <span className="font-semibold">{o.slot.faction}</span>
                  <span className="font-mono">{formatMsk(o.at)} МСК</span>
                  <span className="text-sm text-muted-foreground">
                    ответственный {o.slot.responsibleName}
                  </span>
                </div>
                <PsidResultForm
                  employees={people.employees}
                  submit={recordPsidCheck.bind(null, o.slot.id, o.at.getTime())}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {rights.configure ? (
        <section className={card}>
          <h2 className={h2}>График</h2>
          {slots.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {slots.map((s) => (
                <li key={s.id} className="rounded-lg border bg-muted px-4 py-3">
                  <PsidSlotEdit
                    initial={s}
                    factions={
                      rules.factions.includes(s.faction) ? rules.factions : [s.faction, ...rules.factions]
                    }
                    psid={people.psid}
                    save={savePsidSlot.bind(null, s.id)}
                    remove={deletePsidSlot.bind(null, s.id)}
                  >
                    <span className="font-mono">{slotText(s)}</span>
                    <span className="font-semibold">{s.faction}</span>
                    <span className="text-sm text-muted-foreground">{s.responsibleName}</span>
                    {s.note ? (
                      <span className="text-sm text-muted-foreground">
                        · <RichLine text={s.note} />
                      </span>
                    ) : null}
                  </PsidSlotEdit>
                </li>
              ))}
            </ul>
          ) : null}
          <PsidSlotAdd factions={rules.factions} psid={people.psid} save={savePsidSlot.bind(null, null)} />
          {!rules.channelId ? (
            <p className="m-0 text-xs text-muted-foreground">
              Канал PSID не выбран (Администрирование → Discord): посты о графике и напоминания в канал не
              уходят (ответственному — уходят).
            </p>
          ) : null}
        </section>
      ) : null}

      <section className={card}>
        <h2 className={h2}>Результаты за 30 дней</h2>
        {shown.length ? (
          <ul className="m-0 grid list-none gap-3 p-0">
            {shown.map((c) => {
              const who = parseParticipants(c.participants);
              return (
                <li key={c.id} className="grid gap-2 border-t pt-3 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[15px]">
                    <span className="font-semibold">{c.faction}</span>
                    <span className="font-mono">{formatMsk(c.occursAt)} МСК</span>
                    <span className={c.conducted ? "text-success" : "text-ems-foreground"}>
                      {c.conducted ? "Проведена" : "Не проведена"}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      ответственный {c.responsibleName}
                      {c.authorId !== c.responsibleId ? ` · отметил(а) ${c.authorName}` : ""}
                    </span>
                  </div>
                  {who.length ? (
                    <p className="m-0 text-sm">
                      <span className="text-muted-foreground">Участники: </span>
                      {who.map((p) => p.name).join(", ")}
                    </p>
                  ) : null}
                  {c.comment ? <RichText text={c.comment} className="text-sm" /> : null}
                  {c.evidence ? <EvidenceView json={c.evidence} empty="" /> : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Результатов пока нет.</p>
        )}
      </section>
    </>
  );
}
