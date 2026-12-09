import {
  DUTY_HOSPITAL_TITLE,
  DUTY_HOSPITALS,
  DUTY_KINDS,
  isIntern,
  dutyMinutes,
  dutyTitle,
  EMS_DEPARTMENTS,
  type EmsDepartment,
  minutesText,
  mskWeekStart,
  toMskLocal,
  WEEK_MS,
} from "@shelby/core/site";
import { type EmsDutyRow, getOpenEmsDuty, listEmsDuties, listOpenEmsDuties } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { DutyFixForm, DutyPanel } from "@/components/duty/duty-forms";
import { OnDutyBoard } from "@/components/duty/on-duty";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canStopDuty, currentDutyRules, dutyRights } from "@/lib/duty";
import { endDuty, fixDuty, startDuty } from "@/lib/duty-actions";
import { formatMsk, formatMskDay, formatMskTime } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Дежурства" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const field =
  "h-9 rounded-md border border-input bg-muted px-3 text-sm text-foreground placeholder:text-muted-foreground";

type Search = { w?: string; dept?: string; h?: string };

function Flags({ d }: { d: EmsDutyRow }) {
  return (
    <>
      {d.autoClosed ? (
        <span className="text-xs text-ems-foreground" title="Не завершено вовремя: закрыто ботом">
          закрыто автоматически
        </span>
      ) : null}
      {d.editedAt ? (
        <span className="text-xs text-muted-foreground" title={d.editReason ?? ""}>
          исправлено{d.editReason ? `: ${d.editReason}` : ""}
        </span>
      ) : null}
    </>
  );
}

const length = (d: EmsDutyRow, now: Date) =>
  minutesText(Math.floor(((d.endedAt ?? now).getTime() - d.startedAt.getTime()) / 60_000));

/**
 * Д9 «Дежурства»: моя смена (начать, таймер, завершить), кто сейчас дежурит по больницам, мои дежурства
 * за неделю и реестр для HAD, HighStaff и инструкторов с исправлением времени.
 */
export default async function DutyPage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/duty");
  const me = viewer.discordId;
  if (!me || !viewer.actor?.employee)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const rights = await dutyRights(viewer);
  const sp = await searchParams;
  const now = new Date();
  const thisWeek = mskWeekStart(now);
  const w = Math.max(-12, Math.min(0, Number.parseInt(sp.w ?? "0", 10) || 0));
  const weekStart = new Date(thisWeek.getTime() + w * WEEK_MS);
  const weekEnd = new Date(weekStart.getTime() + WEEK_MS);
  const dept =
    sp.dept && (rights.departments as readonly string[]).includes(sp.dept)
      ? (sp.dept as EmsDepartment)
      : null;
  const hospital =
    sp.h && (sp.h === "fa" || (DUTY_HOSPITALS as readonly string[]).includes(sp.h)) ? sp.h : undefined;
  const db = getDb();
  const [{ rules }, open, onDuty, mine, registry] = await Promise.all([
    currentDutyRules(),
    getOpenEmsDuty(db, me),
    listOpenEmsDuties(db),
    listEmsDuties(db, { userId: me, from: thisWeek, to: new Date(thisWeek.getTime() + WEEK_MS) }),
    rights.departments.length
      ? listEmsDuties(db, {
          departments: dept ? [dept] : rights.all ? undefined : rights.departments,
          ...(hospital === "fa" ? { kind: "fa" as const } : { hospital }),
          from: weekStart,
          to: weekEnd,
          limit: 500,
        })
      : [],
  ]);
  const stoppable = new Set(
    (
      await Promise.all(
        onDuty.map(async (d) => (d.userId !== me && (await canStopDuty(viewer, d)) ? d.id : 0)),
      )
    ).filter(Boolean),
  );
  const myMinutes = dutyMinutes(mine, { start: thisWeek, end: new Date(thisWeek.getTime() + WEEK_MS) }, now);
  const href = (patch: Partial<Search>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({
      w: w ? String(w) : undefined,
      dept: dept ?? undefined,
      h: hospital,
      ...patch,
    }))
      if (v) q.set(k, v);
    return `?${q.toString()}`;
  };
  const range = `${formatMskDay(weekStart).slice(0, 5)} – ${formatMskDay(new Date(weekEnd.getTime() - 1)).slice(0, 5)}`;
  const totals = new Map<string, { name: string; minutes: number }>();
  for (const d of registry) {
    const t = totals.get(d.userId) ?? { name: d.userName, minutes: 0 };
    t.minutes += dutyMinutes([d], { start: weekStart, end: weekEnd }, now);
    totals.set(d.userId, t);
  }

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Моя служба" }, { label: page.title }]}
        title={page.title}
        lead={`Начните дежурство, когда заступаете, и завершите, когда уходите. Забытое закроется само через ${rules.autoCloseHours} ч с пометкой.`}
        actions={
          rights.configure ? (
            <Link
              href="/admin/norms?scope=duty"
              className="text-sm text-amber-300 no-underline hover:underline"
            >
              Настройки
            </Link>
          ) : null
        }
      />
      {rules.note ? <RichText text={rules.note} className="text-muted-foreground" /> : null}

      {rights.own ? (
        <section className={card}>
          <h2 className={h2}>Моя смена</h2>
          <DutyPanel
            key={open ? `open:${open.id}` : "closed"}
            open={
              open
                ? {
                    title: dutyTitle(open),
                    startedAt: open.startedAt.getTime(),
                    startedText: formatMsk(open.startedAt),
                  }
                : null
            }
            kinds={isIntern(viewer.actor) ? ["hospital"] : DUTY_KINDS}
            start={startDuty}
            end={endDuty}
          />
        </section>
      ) : null}

      <section className="grid gap-3">
        <h2 className={h2}>Сейчас на дежурстве</h2>
        <OnDutyBoard duties={onDuty} me={me} stoppable={stoppable} />
      </section>

      {mine.length ? (
        <section className={card}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={h2}>Мои дежурства на этой неделе</h2>
            <span className="font-display text-xl font-semibold">{minutesText(myMinutes)}</span>
          </div>
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {mine.map((d) => (
              <li key={d.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                <span className="font-mono">{formatMsk(d.startedAt)}</span>
                <span>{dutyTitle(d)}</span>
                <span className="font-mono">{d.endedAt ? length(d, now) : "идёт"}</span>
                <Flags d={d} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {rights.departments.length ? (
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={h2}>Реестр дежурств</h2>
            <nav aria-label="Недели" className="flex items-center gap-3 text-sm">
              <Link href={href({ w: String(w - 1) })} className="text-amber-300 no-underline hover:underline">
                ← Раньше
              </Link>
              <span className="font-mono text-muted-foreground">{range}</span>
              {w < 0 ? (
                <Link
                  href={href({ w: String(w + 1) })}
                  className="text-amber-300 no-underline hover:underline"
                >
                  Позже →
                </Link>
              ) : null}
            </nav>
          </div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            {w ? <input type="hidden" name="w" value={w} /> : null}
            <label className="grid gap-1 text-xs text-muted-foreground">
              Отдел
              <select name="dept" defaultValue={dept ?? ""} className={field}>
                <option value="">{rights.all ? "Все" : "Мои отделы"}</option>
                {EMS_DEPARTMENTS.filter((d) => rights.departments.includes(d)).map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Где
              <select name="h" defaultValue={hospital ?? ""} className={field}>
                <option value="">Все</option>
                <option value="fa">ПМП</option>
                {DUTY_HOSPITALS.map((h) => (
                  <option key={h} value={h}>
                    {DUTY_HOSPITAL_TITLE[h]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={cn(field, "bg-secondary hover:bg-ink-700")}>
              Показать
            </button>
          </form>
          {totals.size ? (
            <p className="m-0 text-sm">
              <span className="text-muted-foreground">Часы за неделю: </span>
              {[...totals.values()]
                .sort((a, b) => b.minutes - a.minutes)
                .map((t) => `${t.name} — ${minutesText(t.minutes)}`)
                .join(" · ")}
            </p>
          ) : null}
          {registry.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {registry.map((d) => (
                <li key={d.id} className="grid gap-2 border-t pt-2 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                    <span className="font-semibold">{d.userName}</span>
                    {d.department ? <span className="text-muted-foreground">{d.department}</span> : null}
                    <span>{dutyTitle(d)}</span>
                    <span className="font-mono">
                      {formatMsk(d.startedAt)} –{" "}
                      {!d.endedAt
                        ? "идёт"
                        : formatMskDay(d.endedAt) === formatMskDay(d.startedAt)
                          ? formatMskTime(d.endedAt)
                          : formatMsk(d.endedAt)}
                    </span>
                    <span className="font-mono text-muted-foreground">{length(d, now)}</span>
                    <Flags d={d} />
                  </div>
                  {d.userId !== me && (rights.fix as readonly string[]).includes(d.department) ? (
                    <DutyFixForm
                      startedAt={toMskLocal(d.startedAt)}
                      endedAt={toMskLocal(d.endedAt ?? now)}
                      submit={fixDuty.bind(null, d.id)}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">За эту неделю дежурств нет.</p>
          )}
        </section>
      ) : null}
    </>
  );
}
