import { formatPrice } from "@shelby/core/site";
import { listCharter, listPrices, listPublishedEmsDocs } from "@shelby/db/site";
import { Avatar } from "@shelby/ui/avatar";
import { Button } from "@shelby/ui/button";
import {
  BanIcon,
  BriefcaseMedicalIcon,
  CalendarClockIcon,
  IdCardIcon,
  MessageSquareWarningIcon,
  RotateCcwIcon,
  ShuffleIcon,
  UserPlusIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { EditProvider } from "@/components/content/edit-provider";
import { EImage, ELink, ERich, EText } from "@/components/content/editable";
import { AllPrices, FormCard } from "@/components/ems-info/parts";
import { EMS_INFO } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
import { getDb } from "@/lib/db";
import { listLeadership } from "@/lib/public-ems";
import { initialsOf } from "@/lib/viewer";

export const metadata: Metadata = { title: "Информация EMS" };

const sectionTitle = "m-0 font-display text-xl font-semibold tracking-[-0.02em]";
const cardTitle = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const more = "text-sm text-amber-300 no-underline hover:underline";

function InfoCard({
  title,
  href,
  hrefLabel,
  children,
  foot,
}: {
  title: string;
  href: string;
  hrefLabel: string;
  children: React.ReactNode;
  foot?: React.ReactNode;
}) {
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <EText k={title} as="h2" className={cardTitle} />
        <Link href={href} className={more}>
          {hrefLabel}
        </Link>
      </div>
      {children}
      {foot ? <div className="flex flex-wrap gap-2 border-t pt-3">{foot}</div> : null}
    </section>
  );
}

/**
 * Б1 «Информация EMS» — порядок блоков из ТЗ: баннер без кнопок; о фракции с карточкой Chief Doctor;
 * кадровые заявления 2×2; публичные сервисы в ряд; устав и документы; лицензии и прейскурант.
 * Тексты и картинки — блоки ✎; устав, цены и Chief Doctor — живые данные.
 */
export default async function EmsInfoPage() {
  const db = getDb();
  const [content, charter, prices, leaders, docs] = await Promise.all([
    loadPageContent(EMS_INFO),
    listCharter(db),
    listPrices(db),
    listLeadership(),
    listPublishedEmsDocs(db, 6),
  ]);
  const chief = leaders.find((p) => p.positions.includes("Chief Doctor")) ?? null;
  const featured = prices.items.filter((i) => i.featured);
  const priceView = {
    categories: prices.categories.map((c) => ({ id: c.id, title: c.title })),
    items: prices.items.map((i) => ({
      id: i.id,
      categoryId: i.categoryId,
      title: i.title,
      description: i.description,
      price: i.price,
      featured: i.featured,
      imageKey: i.imageKey,
    })),
  };

  return (
    <EditProvider {...content}>
      <h1 className="sr-only">Информация EMS</h1>
      <EImage
        k="banner.image"
        className="cut-tr overflow-hidden rounded-xl border"
        imgClassName="aspect-[16/5] w-full object-cover"
      />

      <section className="grid gap-6 rounded-xl border bg-card p-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:p-8">
        <EImage
          k="about.image"
          className="overflow-hidden rounded-lg"
          imgClassName="h-full w-full object-cover"
        />
        <div className="grid content-start gap-4">
          <EText k="about.title" as="h2" className={sectionTitle} />
          <ERich k="about.body" className="text-muted-foreground" />
          <div className="flex items-center gap-3 justify-self-start rounded-lg border bg-muted px-4 py-3">
            {chief ? <Avatar src={chief.avatarUrl} initials={initialsOf(chief.name)} /> : null}
            <div className="grid gap-0.5">
              <span className="eyebrow text-[11px] text-primary">Chief Doctor</span>
              <span className="text-[15px] font-semibold">{chief?.name ?? "Не назначен"}</span>
              {chief?.staticId ? (
                <span className="font-mono text-xs text-muted-foreground">Static {chief.staticId}</span>
              ) : null}
            </div>
            <Link href="/ems/leadership" className={`${more} ml-3`}>
              Руководство
            </Link>
          </div>
        </div>
      </section>

      <section id="join" className="grid scroll-mt-20 gap-4">
        <EText k="hr.title" as="h2" className={sectionTitle} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormCard k="hr.blacklist" icon={<BanIcon strokeWidth={1.75} />} />
          <FormCard k="hr.restore" icon={<RotateCcwIcon strokeWidth={1.75} />} />
          <FormCard k="hr.transfer" icon={<ShuffleIcon strokeWidth={1.75} />} />
          <FormCard k="hr.join" icon={<UserPlusIcon strokeWidth={1.75} />} />
        </div>
      </section>

      <section id="services" className="grid scroll-mt-20 gap-4">
        <EText k="services.title" as="h2" className={sectionTitle} />
        <div className="grid gap-4 md:grid-cols-3">
          <FormCard k="services.feedback" icon={<MessageSquareWarningIcon strokeWidth={1.75} />} />
          <FormCard k="services.appointment" icon={<CalendarClockIcon strokeWidth={1.75} />} />
          <FormCard k="services.pass" icon={<IdCardIcon strokeWidth={1.75} />} />
        </div>
      </section>

      <div id="rules" className="grid scroll-mt-20 gap-4 md:grid-cols-2">
        <InfoCard title="charter.title" href="/ems/charter" hrefLabel="Открыть устав">
          {charter.chapters.length ? (
            <ul className="scrollbar-thin m-0 grid max-h-56 list-none gap-0.5 overflow-y-auto p-0">
              {charter.chapters.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/ems/charter#ch-${c.number}`}
                    className="flex gap-3 rounded-md px-2 py-1.5 text-[15px] text-foreground no-underline hover:bg-accent"
                  >
                    <span className="font-mono text-sm text-primary">{c.number}.</span>
                    <span className="min-w-0 truncate">{c.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Устав пока не загружен.</p>
          )}
        </InfoCard>
        <InfoCard title="docs.title" href="/ems/documents" hrefLabel="Все документы">
          {docs.length ? (
            <ul className="m-0 grid list-none gap-0.5 p-0">
              {docs.map((d) => (
                <li key={d.id}>
                  <Link
                    href={`/ems/documents/${d.id}`}
                    className="flex gap-3 rounded-md px-2 py-1.5 text-[15px] text-foreground no-underline hover:bg-accent"
                  >
                    <span className="min-w-0 flex-1 truncate">{d.title}</span>
                    {d.category ? (
                      <span className="shrink-0 text-sm text-muted-foreground">{d.category}</span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Опубликованных документов пока нет.</p>
          )}
        </InfoCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <InfoCard
          title="licenses.title"
          href="/ems/licenses"
          hrefLabel="Подробнее"
          foot={
            <>
              <Button asChild variant="outline" size="sm">
                <Link href="/ems/licenses">Реестр лицензий</Link>
              </Button>
              <ELink
                k="licenses.apply"
                className="inline-flex h-8 items-center rounded-md bg-secondary px-3 text-sm text-secondary-foreground no-underline hover:bg-ink-700"
              />
            </>
          }
        >
          <div className="grid gap-4">
            <EImage
              k="licenses.image"
              className="overflow-hidden rounded-lg"
              imgClassName="w-full object-cover"
            />
            <ERich k="licenses.body" className="text-sm text-muted-foreground" />
          </div>
        </InfoCard>
        <InfoCard
          title="prices.title"
          href="/ems/prices"
          hrefLabel="Прейскурант"
          foot={prices.items.length ? <AllPrices {...priceView} /> : null}
        >
          {featured.length ? (
            <ul className="m-0 grid list-none gap-0 p-0">
              {featured.map((p) => (
                <li key={p.id} className="flex items-baseline gap-3 border-b py-2 last:border-b-0">
                  <span className="flex items-center gap-2 text-[15px]">
                    <BriefcaseMedicalIcon
                      aria-hidden
                      className="size-4 text-muted-foreground"
                      strokeWidth={1.75}
                    />
                    {p.title}
                  </span>
                  <span className="ml-auto font-mono text-[15px] font-semibold whitespace-nowrap text-primary">
                    {formatPrice(p.price)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">
              Цены появятся, когда руководство заполнит прейскурант.
            </p>
          )}
        </InfoCard>
      </div>
    </EditProvider>
  );
}
