import { canOpen, daysSince, type WeeklyState, weeklyState, weeklyTerms } from "@shelby/core/site";
import { getEmsMemberNames, listEmsRankHistory } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { ArrowRightIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { myPromotion, type PromotionChoice, type WeeklyChoice } from "@/lib/ranks";
import { getViewer } from "@/lib/viewer";
import { RichLine } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Ранг и недельник" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const cardTitle = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

function NormLine({ c }: { c: PromotionChoice }) {
  const n = c.norm;
  const a = c.actions;
  if (!n && !a) return null;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
      {a ? (
        <span className={a.done >= a.needed ? "text-success" : undefined}>
          служебных действий с прошлого повышения: {a.done} из {a.needed}
        </span>
      ) : null}
      {!n ? null : (
        <>
          {n.minPoints !== null ? <span>норматив: {n.minPoints} баллов</span> : null}
          {n.note ? (
            <span className="basis-full">
              <RichLine text={n.note} />
            </span>
          ) : null}
        </>
      )}
    </span>
  );
}

/** past — окно этой недели ещё впереди: подать можно только недельник за прошлую. */
/** Сроки недельника и что сейчас: свои у основного и у старшего состава (№127). */
function weeklyNote(department: string, now: Date): { state: WeeklyState; text: string } {
  const t = weeklyTerms(department, now);
  const state = weeklyState(department, now);
  const minus = (d: Date) => formatMsk(new Date(d.getTime() - 60_000));
  const span = `${formatMsk(t.start)} — ${minus(t.due)} МСК`;
  const graced = t.close > t.due;
  const tail =
    state === "closed"
      ? now < t.start
        ? ` Откроется ${formatMsk(t.start)} МСК.`
        : " Срок прошёл, следующий откроется в четверг."
      : state === "late"
        ? ` Сейчас — с отметкой «Поздно», до ${minus(t.close)} МСК.`
        : graced
          ? ` С ${formatMsk(t.due)} до ${minus(t.close)} МСК — с отметкой «Поздно», потом не принимается.`
          : " Потом форма закрыта.";
  return { state, text: `Подаётся ${span}.${tail}` };
}

function Weekly({ w, now }: { w: WeeklyChoice; now: Date }) {
  const { state, text } = weeklyNote(w.department, now);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-muted px-4 py-3">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-[15px] font-semibold">{w.title}</span>
        {/* Минимум не задан — сотруднику писать не о чем. */}
        {w.minPoints !== null ? (
          <span className="text-sm text-muted-foreground">Минимум {w.minPoints} баллов</span>
        ) : null}
        <span className="text-sm text-muted-foreground">{text}</span>
      </div>
      {state === "closed" ? null : w.form ? (
        <Button asChild variant={state === "open" ? "default" : "secondary"}>
          <Link href={`/ems/forms/${w.form.slug}`}>
            {state === "late" ? "Подать с отметкой «Поздно»" : "Подать недельник"}
          </Link>
        </Button>
      ) : (
        <span className="text-sm text-muted-foreground">Форму ещё не создали.</span>
      )}
    </li>
  );
}

function Choice({ c }: { c: PromotionChoice }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-muted px-4 py-3">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-[15px] font-semibold">{c.title}</span>
        {c.to !== null ? (
          <span className="flex items-center gap-2 font-mono text-sm text-primary">
            {c.from} <ArrowRightIcon aria-label="на" className="size-3.5" /> {c.to} ранг
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">{c.blocked}</span>
        )}
        <NormLine c={c} />
      </div>
      {c.to === null ? null : c.actions && c.actions.done < c.actions.needed ? (
        <span className="text-sm text-muted-foreground">
          Отчёт можно подать после {c.actions.needed} действий.
        </span>
      ) : c.form ? (
        <Button asChild>
          <Link href={`/ems/forms/${c.form.slug}`}>Подать отчёт</Link>
        </Button>
      ) : (
        <span className="text-sm text-muted-foreground">
          Форму ещё не создали — спросите куратора отдела.
        </span>
      )}
    </li>
  );
}

/**
 * В4 «Ранг и недельник»: текущий ранг, свой отчёт на повышение (по рангу, отделу и должности) и
 * история ранга; нормативы (Ж4) на следующий ранг и недельники: основной состав Чт–Сб МСК, старший — Чт–Вс 08:00, вне срока закрыты (№127).
 */
export default async function MyRankPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/rank");
  if (!canOpen(viewer.access, page.audience) || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const db = getDb();
  const [{ rank, choices, weekly, dueAt }, history] = await Promise.all([
    myPromotion(viewer),
    listEmsRankHistory(db, viewer.discordId),
  ]);
  const since = history.find((h) => h.rankTo === rank)?.at ?? null;
  const days = since ? daysSince(since) : null;
  const now = new Date();
  const names = await getEmsMemberNames(
    db,
    history.map((h) => h.by).filter((id): id is string => id !== null),
  );

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Карьера" }, { label: page.title }]}
        title={page.title}
        lead="Ранг выставляет старший состав после кадрового аудита. Одобренный отчёт сам ранг не меняет: сначала повышение в игре."
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <section className={card}>
          <h2 className={cardTitle}>Мой ранг</h2>
          {rank === null ? (
            <p className="m-0 text-sm text-muted-foreground">
              Ранг на сайте ещё не выдан. Его выставит старший состав вашего отдела — после этого здесь
              появится отчёт на повышение.
            </p>
          ) : (
            <p className="m-0 font-display text-5xl font-semibold tracking-[-0.03em] text-primary">{rank}</p>
          )}
          {since ? (
            <p className="m-0 text-sm text-muted-foreground">
              С {formatMsk(since)} МСК · {days} дн.
            </p>
          ) : null}
          {dueAt ? (
            dueAt < new Date() ? (
              <p className="m-0 text-sm text-ems-foreground">Срок повышения прошёл {formatMsk(dueAt)} МСК.</p>
            ) : (
              <p className="m-0 text-sm">Нужно повыситься до {formatMsk(dueAt)} МСК.</p>
            )
          ) : null}
        </section>

        <section className={card}>
          <h2 className={cardTitle}>Повышение</h2>
          {choices.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {choices.map((c) => (
                <Choice key={c.title} c={c} />
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">
              {rank === null
                ? "Отчёт на повышение появится, когда будет выдан ранг."
                : "Нет отдела: отчёт на повышение подаёт сотрудник отдела."}
            </p>
          )}
        </section>
      </div>

      {weekly.length ? (
        <section className={card}>
          <h2 className={cardTitle}>Мой недельник</h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {weekly.map((w) => (
              <Weekly key={w.department} w={w} now={now} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className={card}>
        <h2 className={cardTitle}>История ранга</h2>
        {history.length ? (
          <ul className="m-0 grid list-none gap-0 p-0">
            {history.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b py-2.5 last:border-b-0"
              >
                <span className="w-36 font-mono text-xs text-muted-foreground">{formatMsk(h.at)}</span>
                <span className="font-mono text-[15px] font-semibold">
                  {h.rankFrom === null ? `выдан ${h.rankTo}` : `${h.rankFrom} → ${h.rankTo}`}
                </span>
                <span className="text-sm text-muted-foreground">
                  {h.by ? (names.get(h.by) ?? h.by) : "—"}
                </span>
                {h.auditUrl ? (
                  <a
                    href={h.auditUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto inline-flex items-center gap-1 text-sm text-amber-300 no-underline hover:underline"
                  >
                    Кадровый аудит <ExternalLinkIcon className="size-3.5" />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Пока пусто.</p>
        )}
      </section>
    </>
  );
}
