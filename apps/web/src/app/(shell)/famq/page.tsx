import { FAMILY_RANK_PERSON } from "@shelby/core/site";
import { Avatar } from "@shelby/ui/avatar";
import { listVehicles } from "@shelby/db/site";
import { CarFrontIcon, Settings2Icon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EditProvider } from "@/components/content/edit-provider";
import { EImage, ELink, ERich, EText } from "@/components/content/editable";
import { FAMQ_INFO } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
import { getDb } from "@/lib/db";
import { missingEnv } from "@/lib/env";
import { getFamilyRoster, type RosterGroup } from "@/lib/family";
import { getViewer, initialsOf } from "@/lib/viewer";

export const metadata: Metadata = { title: "Семья Shelby" };

/** Ранги руководства: их участники видны всем по именам, остальной состав — только численностью. */
const LEAD_RANKS = new Set(["leader", "first_lady", "dep_leaders", "assistant_leaders"]);

function SectionTitle({ k }: { k: string }) {
  return <EText k={k} as="h2" className="m-0 font-display text-xl font-semibold tracking-[-0.02em]" />;
}

function Leaders({ groups }: { groups: RosterGroup[] }) {
  const people = groups.flatMap((g) =>
    g.people.map((p) => ({ ...p, rank: FAMILY_RANK_PERSON[g.key] ?? g.title })),
  );
  if (!people.length)
    return (
      <p className="m-0 text-sm text-muted-foreground">
        Список появится, когда в настройках бота семьи будут заданы роли рангов.
      </p>
    );
  return (
    <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
      {people.map((p) => (
        <li key={p.discordId} className="flex items-center gap-3 rounded-xl border bg-card p-4">
          <Avatar src={p.avatarUrl} initials={initialsOf(p.name)} className="size-11" />
          <span className="grid min-w-0 gap-0.5">
            <span className="truncate text-[15px] font-semibold">{p.name}</span>
            <span className="text-sm text-primary">{p.rank}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function RosterCounts({ groups, total }: { groups: RosterGroup[]; total: number }) {
  if (!groups.length) return <p className="m-0 text-sm text-muted-foreground">Ранги ещё не настроены.</p>;
  return (
    <div className="grid gap-3">
      <p className="m-0 text-muted-foreground">
        В семье <span className="font-semibold text-foreground">{total}</span> по рангам:
      </p>
      <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
        {groups.map((g) => (
          <li key={g.key} className="grid gap-0.5 rounded-lg border bg-card px-4 py-3">
            <span className="text-sm text-muted-foreground">
              <span aria-hidden>{g.emoji} </span>
              {g.title}
            </span>
            <span className="font-display text-2xl font-semibold tabular-nums">{g.people.length}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Е1 «Семья Shelby» — публичная, по схеме ТЗ: баннер, кто мы, руководство, состав, имущество и автопарк,
 * мероприятия и фото, «Вступить в семью» (заявка — в Discord семьи). Тексты и фото — блоки ✎ (правит и
 * руководство семьи), руководство, численность и автопарк — из кэша и таблиц бота семьи.
 */
export default async function FamqPage() {
  const live = missingEnv().length === 0;
  const [content, viewer, roster, vehicles] = await Promise.all([
    loadPageContent(FAMQ_INFO),
    getViewer(),
    live ? getFamilyRoster() : Promise.resolve({ groups: [], total: 0 }),
    live ? listVehicles(getDb()) : Promise.resolve([]),
  ]);
  const leaders = roster.groups.filter((g) => LEAD_RANKS.has(g.key));
  const canSettings = viewer.access.admin || viewer.access.familyLead;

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
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <a href="#join" className="text-amber-300 no-underline hover:underline">
              Вступить в семью
            </a>
            {canSettings ? (
              <Link
                href="/famq/bot"
                className="inline-flex items-center gap-1.5 text-muted-foreground no-underline hover:text-foreground"
              >
                <Settings2Icon className="size-4" strokeWidth={1.75} />
                Настройки бота
              </Link>
            ) : null}
          </div>
        </div>
        <EImage
          k="hero.image"
          className="cut-tr overflow-hidden rounded-lg"
          imgClassName="h-full w-full object-cover"
        />
      </section>

      <section className="grid gap-3">
        <SectionTitle k="about.title" />
        <ERich k="about.body" className="max-w-[65ch] text-muted-foreground" />
      </section>

      <section className="grid gap-4">
        <SectionTitle k="leaders.title" />
        <Leaders groups={leaders} />
      </section>

      <section className="grid gap-4">
        <SectionTitle k="roster.title" />
        <RosterCounts groups={roster.groups} total={roster.total} />
      </section>

      <section className="grid gap-4">
        <SectionTitle k="property.title" />
        <ERich k="property.body" className="max-w-[65ch] text-muted-foreground" />
        {vehicles.length ? (
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {vehicles.map((v) => (
              <li key={v.id} className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
                <CarFrontIcon className="size-5 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
                <span className="grid min-w-0">
                  <span className="truncate font-semibold">{v.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {[v.kind, v.status === "REPAIR" ? "в ремонте" : null].filter(Boolean).join(" · ") ||
                      "Транспорт"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="grid gap-4">
        <SectionTitle k="life.title" />
        <ERich k="life.body" className="max-w-[65ch] text-muted-foreground" />
        <div className="grid gap-3 sm:grid-cols-3">
          {(["life.photo1", "life.photo2", "life.photo3"] as const).map((k) => (
            <EImage
              key={k}
              k={k}
              className="overflow-hidden rounded-lg"
              imgClassName="aspect-[4/3] w-full object-cover"
            />
          ))}
        </div>
      </section>

      <section id="join" className="grid scroll-mt-20 gap-3 rounded-xl border bg-card p-6">
        <SectionTitle k="join.title" />
        <ERich k="join.body" className="text-muted-foreground" />
        <ELink k="join.link" className="justify-self-start text-amber-300 no-underline hover:underline" />
      </section>
    </EditProvider>
  );
}
