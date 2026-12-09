import { canOpen, FAMILY_SETTINGS, type FamilyFieldValue, readFamilyField } from "@shelby/core/site";
import {
  getSetting,
  lastFamilyMemberUpdate,
  listFamilyMembersWithRoles,
  recentFamilyBotJobs,
} from "@shelby/db/site";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { FamilySectionForm, type FamilyOptions } from "@/components/family/settings-form";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { missingEnv } from "@/lib/env";
import { loadFamilyCheckContext } from "@/lib/family";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Бот семьи" };

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

const JOB_STATUS: Record<string, string> = {
  pending: "ждёт бота",
  done: "выполнено",
  failed: "не получилось",
};

/**
 * Е7 «Бот семьи»: руководство семьи меняет настройки бота на сайте — те же ключи и проверки, что
 * у `/настройки`. Роли, каналы и участники — из кэша сервера семьи (его ведёт бот). Сложные разделы
 * (контракты, правила, доступ к командам, фильтр слов, панели) пока только в Discord.
 */
export default async function FamilyBotPage() {
  const viewer = await getViewer();
  const page = findPage("/famq/bot")!;
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path="/famq/bot" />;
  if (missingEnv().length) return <p className="text-muted-foreground">База не настроена.</p>;

  const db = getDb();
  const [ctx, members, synced, jobs] = await Promise.all([
    loadFamilyCheckContext(),
    listFamilyMembersWithRoles(db),
    lastFamilyMemberUpdate(db),
    recentFamilyBotJobs(db, 5),
  ]);
  const options: FamilyOptions = {
    roles: ctx.roleList.map((r) => ({
      roleId: r.roleId,
      name: r.name,
      color: r.color,
      assignable: r.assignable,
    })),
    channels: ctx.channelList.map((c) => ({
      channelId: c.channelId,
      name: c.name,
      type: c.type,
      parentName: c.parentName,
    })),
    members: members.map((m) => ({ discordId: m.discordId, name: m.name })),
  };
  const sections = await Promise.all(
    FAMILY_SETTINGS.map(async (section) => {
      const initial: Record<string, FamilyFieldValue> = {};
      for (const field of section.fields)
        initial[field.key] = readFamilyField(field, await getSetting(db, field.key));
      return { section, initial };
    }),
  );

  const noCache = options.roles.length === 0;
  return (
    <>
      <PageHead
        crumbs={[{ href: "/famq", label: "FAMQ" }, { label: "Бот семьи" }]}
        title="Бот семьи"
        lead="Настройки бота Shelby — те же, что в /настройки в Discord. Изменение сразу видно боту, а бот пишет его в лог настроек."
      />
      {noCache ? (
        <p role="alert" className="m-0 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Бот семьи ещё не прислал роли и каналы сервера. Они появятся после его перезапуска с новой версией.
        </p>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          Роли, каналы и участники — с сервера семьи
          {synced ? `, данные на ${dateTime.format(synced)} МСК` : ""}. Контракты, правила, доступ к командам,
          фильтр слов и публикация панелей — пока в Discord, в /настройки.
        </p>
      )}
      <nav aria-label="Разделы" className="flex flex-wrap gap-2">
        {sections.map(({ section }) => (
          <a
            key={section.key}
            href={`#s-${section.key}`}
            className="rounded-full border px-3 py-1 text-sm text-muted-foreground no-underline hover:border-primary/50 hover:text-foreground"
          >
            {section.title}
          </a>
        ))}
      </nav>
      <div className="grid gap-4">
        {sections.map(({ section, initial }) => (
          <FamilySectionForm
            key={section.key}
            section={section}
            initial={initial}
            options={options}
            familyRoleId={ctx.familyRoleId}
          />
        ))}
      </div>
      {jobs.length ? (
        <section className="grid gap-2">
          <h2 className="m-0 font-display text-lg font-semibold">Последние правки с сайта</h2>
          <ul className="m-0 grid list-none gap-1 p-0 text-sm">
            {jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap gap-x-3 text-muted-foreground">
                <span className="tabular-nums">{dateTime.format(j.createdAt)}</span>
                <span className={j.status === "failed" ? "text-ems-foreground" : undefined}>
                  {JOB_STATUS[j.status] ?? j.status}
                </span>
                {j.lastError ? <span className="text-ems-foreground">{j.lastError}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
