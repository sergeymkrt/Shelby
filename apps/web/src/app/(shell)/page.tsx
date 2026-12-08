import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type * as React from "react";
import { EditProvider } from "@/components/content/edit-provider";
import { EImage, ELink, ERich, EText } from "@/components/content/editable";
import { QuickActions } from "@/components/home/quick-actions";
import { EMS_INFO, HOME } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: { absolute: "Shelby" } };

function SectionTitle({ k }: { k: string }) {
  return <EText k={k} as="h2" className="m-0 font-display text-xl font-semibold tracking-[-0.02em]" />;
}

function SideCard({
  href,
  title,
  body,
  mark,
}: {
  href: string;
  title: string;
  body: string;
  mark: React.ReactNode;
}) {
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-6">
      <div className="flex items-center gap-3">
        {mark}
        <EText k={title} as="h3" className="m-0 font-display text-lg font-semibold tracking-[-0.015em]" />
      </div>
      <ERich k={body} className="text-muted-foreground" />
      <Link href={href} className="justify-self-start text-sm text-amber-300 no-underline hover:underline">
        Подробнее
      </Link>
    </section>
  );
}

/** Медицинский крест — двумя прямоугольниками на `ems` (README дизайн-системы, «Иконки»). */
function EmsMark() {
  return (
    <span aria-hidden className="relative inline-block size-7 rounded-md bg-ems">
      <span className="absolute inset-x-[11px] inset-y-[6px] bg-destructive-foreground" />
      <span className="absolute inset-x-[6px] inset-y-[11px] bg-destructive-foreground" />
    </span>
  );
}

function FamqMark() {
  return (
    <span
      aria-hidden
      className="inline-grid size-7 place-items-center rounded-md bg-primary font-display text-sm font-extrabold text-primary-foreground"
    >
      S
    </span>
  );
}

/**
 * А1 «Главная Shelby» по схеме ТЗ: баннер, быстрые действия (подняты 2026-12-08: с них начинает
 * новый человек), коротко о сайте, карточки EMS и FAMQ, «О проекте», помощь и контакты. Тексты — блоки ✎ (content/pages.ts).
 * Служебного (отчёты, взыскания, рейтинги) здесь нет.
 */
export default async function HomePage() {
  const { access } = await getViewer();
  // Сотруднику главная — В1; техадминистратор остаётся: он правит эту страницу.
  if (access.ems && !access.admin) redirect("/ems/home");
  const [content, info] = await Promise.all([loadPageContent(HOME), loadPageContent(EMS_INFO)]);
  // «Вступить в EMS» — на форму трудоустройства из «Информации EMS»; адрес не вписан — к карточкам форм там же.
  const join = info.blocks["hr.join"]?.value;
  const joinHref = (join?.kind === "link" && join.href) || "/ems/info#join";
  return (
    <EditProvider {...content}>
      <section className="grid items-center gap-6 rounded-xl border bg-card p-6 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:p-8">
        <div className="grid content-start gap-2">
          <EText k="hero.overline" as="p" className="eyebrow m-0 text-primary" />
          <EText
            k="hero.title"
            as="h1"
            className="m-0 font-display text-[clamp(32px,4.5vw,48px)] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance"
          />
          <ERich k="hero.lead" className="mt-2 max-w-[60ch] text-[17px] text-muted-foreground" />
        </div>
        <EImage
          k="hero.image"
          className="cut-tr overflow-hidden rounded-lg"
          imgClassName="h-full w-full object-cover"
        />
      </section>

      <section className="grid gap-4" aria-labelledby="quick-actions">
        <span id="quick-actions">
          <SectionTitle k="actions.title" />
        </span>
        <QuickActions joinHref={joinHref} />
      </section>

      <section className="grid gap-3">
        <SectionTitle k="intro.title" />
        <ERich k="intro.body" className="max-w-[65ch] text-muted-foreground" />
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <SideCard href="/ems/info" title="card.ems.title" body="card.ems.body" mark={<EmsMark />} />
        <SideCard href="/famq" title="card.famq.title" body="card.famq.body" mark={<FamqMark />} />
      </div>

      <section className="grid gap-3">
        <SectionTitle k="about.title" />
        <ERich k="about.body" className="max-w-[65ch] text-muted-foreground" />
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-6">
        <SectionTitle k="contacts.title" />
        <ERich k="contacts.body" className="text-muted-foreground" />
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <ELink k="contacts.discordEms" className="text-amber-300 no-underline hover:underline" />
          <ELink k="contacts.discordShelby" className="text-amber-300 no-underline hover:underline" />
        </div>
      </section>
    </EditProvider>
  );
}
