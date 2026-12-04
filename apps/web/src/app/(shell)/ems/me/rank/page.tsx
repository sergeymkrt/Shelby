import { canOpen } from "@shelby/core/site";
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
import { myPromotion, type PromotionChoice } from "@/lib/ranks";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Отчётность и мой ранг" };

const card = "grid content-start gap-3 rounded-xl border bg-card p-5";
const cardTitle = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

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
      </div>
      {c.to === null ? null : c.form ? (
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
 * В4 «Отчётность и мой ранг»: текущий ранг, свой отчёт на повышение (по рангу, отделу и должности) и
 * история ранга. Нормативы и недельник — этап 8.
 */
export default async function MyRankPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/me/rank");
  if (!canOpen(viewer.access, page.audience) || !viewer.discordId)
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;

  const db = getDb();
  const [{ rank, choices }, history] = await Promise.all([
    myPromotion(viewer),
    listEmsRankHistory(db, viewer.discordId),
  ]);
  const names = await getEmsMemberNames(
    db,
    history.map((h) => h.by).filter((id): id is string => id !== null),
  );

  return (
    <>
      <PageHead
        crumbs={[{ label: "Моё" }, { label: page.title }]}
        overline="В4"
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
          <p className="m-0 text-xs text-muted-foreground">Нормативы и недельник появятся на этапе 8.</p>
        </section>
      </div>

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
