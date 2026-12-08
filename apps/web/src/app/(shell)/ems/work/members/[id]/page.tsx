import { canOpen } from "@shelby/core/site";
import { Avatar } from "@shelby/ui/avatar";
import { buttonVariants } from "@shelby/ui/button";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/denied";
import { MemberEditForm } from "@/components/members/member-edit";
import { PageHead } from "@/components/shell/page-head";
import { formatMsk } from "@/lib/format";
import { MEMBER_HISTORY, memberCard, type MemberHistoryGroup } from "@/lib/members";
import { pageByPath } from "@/lib/pages";
import { getViewer, initialsOf } from "@/lib/viewer";

export const metadata: Metadata = { title: "Карточка сотрудника" };

const card = "grid content-start gap-4 rounded-xl border bg-card p-5";
const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";
const chip = (active: boolean) =>
  cn(
    "inline-flex h-8 items-center rounded-full border px-3 text-[13px] no-underline",
    active ? "border-primary/60 text-foreground" : "text-muted-foreground hover:text-foreground",
  );

function Now({
  title,
  empty,
  items,
}: {
  title: string;
  empty: string;
  items: { id: number; title: string; note: string; link: string; late?: boolean }[];
}) {
  return (
    <div className="grid min-w-0 content-start gap-1.5 text-sm">
      <h3 className="m-0 text-xs font-normal text-muted-foreground">{title}</h3>
      {items.length ? null : <span>{empty}</span>}
      {items.map((i) => (
        <span key={i.id} className="grid">
          <Link href={i.link} prefetch={false} className="text-amber-300 no-underline hover:underline">
            {i.title}
          </Link>
          {i.note ? (
            <span className={cn("text-xs", i.late ? "text-ems-foreground" : "text-muted-foreground")}>
              {i.late ? `просрочено: ${i.note}` : i.note}
            </span>
          ) : null}
        </span>
      ))}
    </div>
  );
}

/** Карточка сотрудника (№91, №95): кто это, смена отдела, должности и ранга руководством, история. */
export default async function MemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ show?: string }>;
}) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/members");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const { id } = await params;
  const c = await memberCard(viewer, id);
  if (!c) notFound();
  const groups = (Object.keys(MEMBER_HISTORY) as MemberHistoryGroup[]).filter((g) =>
    c.history.some((e) => e.group === g),
  );
  const asked = (await searchParams).show;
  const show = groups.find((g) => g === asked) ?? null;
  const list = c.history.filter((e) => !show || e.group === show).slice(0, 200);
  const facts: [string, string][] = [
    ["Отдел", c.departments.join(", ") || "—"],
    ["Должность", c.positions.join(", ") || (c.employee ? "Сотрудник" : "Не сотрудник EMS")],
    ["Ранг", c.place.rank === null ? "не выдан" : String(c.place.rank)],
    ["Static", c.member.staticId ?? "—"],
    ["На сервере с", c.member.joinedAt ? formatMsk(c.member.joinedAt) : "—"],
    ...(c.member.leftAt ? [["Выход с сервера", formatMsk(c.member.leftAt)] as [string, string]] : []),
  ];
  const problem = c.editable
    ? `: ${c.roleChange?.error ?? "неизвестная ошибка"}. Роль бота должна быть выше выдаваемых и с правами «Управлять ролями» и «Управлять никнеймами».`
    : ".";

  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { href: page.path, label: page.title }, { label: c.name }]}
        title={c.name}
        actions={
          c.punishable ? (
            <Link
              href={`/ems/work/discipline?tab=new&subject=${id}`}
              className={buttonVariants({ variant: "secondary" })}
            >
              Выдать взыскание
            </Link>
          ) : null
        }
      />
      <div className={cn("grid gap-5", c.editable && "lg:grid-cols-2")}>
        <section className={card}>
          <div className="flex items-center gap-4">
            <Avatar
              src={c.member.avatarUrl}
              initials={initialsOf(c.name)}
              className="size-16 [&_span]:text-lg"
            />
            <div className="grid min-w-0 gap-1">
              <span className="truncate font-semibold">{c.member.serverNick ?? c.name}</span>
              <span className="truncate text-sm text-muted-foreground">@{c.member.username}</span>
              <span className="font-mono text-xs text-muted-foreground">ID {id}</span>
            </div>
          </div>
          <dl className="m-0 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            {facts.map(([label, value]) => (
              <div key={label} className="grid gap-0.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="m-0">{value}</dd>
              </div>
            ))}
          </dl>
          {c.roleChange ? (
            <p role="note" className="m-0 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm">
              {c.roleChange.failed
                ? `Бот не смог поменять роли или ник в Discord${problem}`
                : "Бот меняет роли и ник в Discord: обновите страницу через несколько секунд."}
            </p>
          ) : null}
        </section>
        {c.editable ? (
          <section className={card}>
            <h2 className={h2}>Отдел, должность и ранг</h2>
            <MemberEditForm
              key={`${c.place.department}:${c.place.standing}:${c.place.rank}`}
              userId={id}
              name={c.name}
              place={c.place}
            />
          </section>
        ) : null}
      </div>

      <section className={card}>
        <h2 className={h2}>Сейчас</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Now
            title="Взыскания"
            empty="Действующих нет"
            items={c.current.punishments.map((p) => ({ ...p, link: `/ems/work/discipline/${p.id}` }))}
          />
          {c.full ? (
            <>
              <Now
                title="Отпуск или перерыв"
                empty="На месте"
                items={c.current.absences.map((a) => ({ ...a, link: `/ems/work/absences/${a.id}` }))}
              />
              <Now title="Последние отчёты" empty="Отчётов нет" items={c.current.reports} />
            </>
          ) : null}
        </div>
      </section>

      <section className={card}>
        <h2 className={h2}>{c.full ? "История" : "История взысканий"}</h2>
        {groups.length > 1 ? (
          <nav aria-label="Что показать" className="flex flex-wrap gap-2">
            <Link href="?" scroll={false} className={chip(!show)}>
              Всё
            </Link>
            {groups.map((g) => (
              <Link key={g} href={`?show=${g}`} scroll={false} className={chip(show === g)}>
                {MEMBER_HISTORY[g]}
              </Link>
            ))}
          </nav>
        ) : null}
        {list.length ? (
          <ol className="m-0 grid list-none divide-y p-0 text-sm">
            {list.map((e) => (
              <li key={e.key} className="flex flex-wrap items-baseline gap-x-3 py-2 first:pt-0 last:pb-0">
                <span className="font-mono text-xs text-muted-foreground">{formatMsk(e.at)}</span>
                {e.link ? (
                  <Link
                    href={e.link}
                    prefetch={false}
                    className="text-amber-300 no-underline hover:underline"
                    {...(e.link.startsWith("/") ? {} : { target: "_blank", rel: "noreferrer" })}
                  >
                    {e.text}
                  </Link>
                ) : (
                  <span>{e.text}</span>
                )}
                {e.by ? <span className="text-xs text-muted-foreground">{e.by}</span> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Записей пока нет.</p>
        )}
      </section>
    </>
  );
}
