import {
  canOpen,
  EMS_DEFAULT_RULES,
  EMS_HARD_RULES,
  EMS_NICK_ISSUE_TEXT,
  EMS_OBJECT_TITLE,
  EMS_PERMISSION_TITLE,
  EMS_SITE_ROLE_INFO,
  type EmsNickIssue,
  hasDepartmentConflict,
  resolveEmsActor,
  unmappedEmsRoles,
} from "@shelby/core/site";
import {
  countEmsMembers,
  getEmsMemberNames,
  listEmsAudit,
  listEmsGrants,
  listEmsMembersWithRoles,
  listEmsNickIssues,
  listEmsRoles,
} from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { BotIcon, CheckIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { pageByPath } from "@/lib/pages";
import { getRoleMap, getViewer } from "@/lib/viewer";
import { removeGrant, removeRoleMapping } from "./actions";
import { DiscordRoleForm, DiscordRoleRow, GrantForm, RoleMapForm } from "./forms";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Роли и права" };

const SECTIONS = [
  ["discord-roles", "Роли Discord"],
  ["map", "Роли сайта"],
  ["grants", "Точечные права"],
  ["conflicts", "Два отдела"],
  ["nicks", "Ник не по формату"],
  ["defaults", "Права по умолчанию"],
  ["history", "Журнал"],
] as const;

function Section({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="grid scroll-mt-20 gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">{title}</h2>
        {aside ? <span className="text-sm text-muted-foreground">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th key={i} className="h-10 px-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const td = "h-11 px-3 align-middle";

function RemoveButton({
  action,
  id,
  label,
}: {
  action: (form: FormData) => Promise<void>;
  id: number;
  label: string;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="ghost" size="icon-sm" aria-label={label} title={label}>
        <XIcon />
      </SubmitButton>
    </form>
  );
}

/**
 * Ж2 «Роли и права»: роль Discord → роль сайта, точечные права, проверка ролей участников,
 * права по умолчанию (матрицы §7.2–7.4 из @shelby/core) и журнал их изменений.
 */
export default async function AdminRolesPage() {
  const viewer = await getViewer();
  const page = pageByPath("/admin/roles");
  if (!canOpen(viewer.access, page.audience)) {
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  }

  const db = getDb();
  const [roles, roleMap, grants, members, membersCount, badNicks, history] = await Promise.all([
    listEmsRoles(db),
    getRoleMap(),
    listEmsGrants(db),
    listEmsMembersWithRoles(db),
    countEmsMembers(db),
    listEmsNickIssues(db),
    listEmsAudit(db, { objectTypes: ["role_map", "grant"], limit: 10 }),
  ]);
  const roleName = new Map(roles.map((r) => [r.roleId, r.name]));
  const people = new Map(members.map((m) => [m.discordId, m.name]));
  const names = await getEmsMemberNames(db, [
    ...grants.filter((g) => g.subject === "user").map((g) => g.subjectId),
    ...history.flatMap((h) => (h.actorId ? [h.actorId] : [])),
  ]);
  const conflicts = members
    .map((m) => ({
      ...m,
      actor: resolveEmsActor({ discordId: m.discordId, roleIds: m.roleIds, mappings: roleMap }),
    }))
    .filter((m) => hasDepartmentConflict(m.actor));
  const employees = members.filter(
    (m) => resolveEmsActor({ discordId: m.discordId, roleIds: m.roleIds, mappings: roleMap }).employee,
  ).length;
  const unmapped = unmappedEmsRoles(roleMap);
  const assignable = roles.filter((r) => !r.managed).map((r) => ({ roleId: r.roleId, name: r.name }));

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        title={page.title}
        lead="Какая роль Discord на сервере EMS что значит на сайте, точечные права людям и ролям, и что разрешено по умолчанию."
      />

      <nav aria-label="Разделы страницы" className="flex flex-wrap gap-2">
        {SECTIONS.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="inline-flex h-8 items-center rounded-full border px-3 text-[13px] text-muted-foreground no-underline hover:text-foreground"
          >
            {label}
          </a>
        ))}
      </nav>

      <Section
        id="discord-roles"
        title="Роли Discord"
        aside="Бота на сервере EMS нет: роли и их названия заводятся здесь"
      >
        {roles.length ? (
          <Table head={["Роль", "ID", ""]}>
            {roles.map((r) => (
              <DiscordRoleRow
                key={r.roleId}
                role={{ roleId: r.roleId, name: r.name }}
                uses={
                  roleMap.filter((m) => m.discordRoleId === r.roleId).length +
                  grants.filter((g) => g.subject === "role" && g.subjectId === r.roleId).length
                }
              />
            ))}
          </Table>
        ) : null}
        <DiscordRoleForm />
      </Section>

      <Section
        id="map"
        title="Роли сайта"
        aside={
          <>
            Входили на сайт: <span className="font-mono text-foreground">{membersCount}</span>, сотрудников
            EMS: <span className="font-mono text-foreground">{employees}</span>
          </>
        }
      >
        {!roles.length ? (
          <EmptyState icon={<BotIcon strokeWidth={1.75} />} title="Ролей Discord пока нет">
            Заведите роли выше по ID — или они появятся сами с названием-заглушкой, когда сотрудники войдут на
            сайт.
          </EmptyState>
        ) : (
          <>
            {!roleMap.some((m) => m.siteRole === "employee") ? (
              <p role="note" className="m-0 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm">
                Роль «Сотрудник EMS» не сопоставлена: кабинет EMS закрыт всем, кроме техадминистраторов.
              </p>
            ) : null}
            {roleMap.length ? (
              <Table head={["Роль Discord", "Роль сайта", "Отдел", "Добавлена", ""]}>
                {roleMap.map((m) => (
                  <tr key={m.id} className="border-b last:border-0">
                    <td className={td}>
                      {roleName.get(m.discordRoleId) ?? <Missing id={m.discordRoleId} />}
                    </td>
                    <td className={td}>{EMS_SITE_ROLE_INFO[m.siteRole].title}</td>
                    <td className={td}>
                      {m.department ? (
                        <span className="font-mono">{m.department}</span>
                      ) : EMS_SITE_ROLE_INFO[m.siteRole].department === "optional" ? (
                        <span className="text-muted-foreground">по роли отдела</span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${td} text-muted-foreground`}>{formatMsk(m.createdAt)}</td>
                    <td className={`${td} w-10`}>
                      <RemoveButton action={removeRoleMapping} id={m.id} label="Убрать строку" />
                    </td>
                  </tr>
                ))}
              </Table>
            ) : null}
            <RoleMapForm roles={assignable} />
          </>
        )}
      </Section>

      <Section
        id="unmapped"
        title="Ещё не сопоставлены"
        aside="Роли сайта без роли Discord: укажите для каждой роль сервера выше"
      >
        {unmapped.length ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {unmapped.map((r) => (
              <li
                key={`${r.siteRole}-${r.department ?? ""}`}
                className="rounded-md border bg-muted px-3 py-1.5 text-sm"
                title={EMS_SITE_ROLE_INFO[r.siteRole].hint}
              >
                {r.title}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<CheckIcon strokeWidth={1.75} />}
            title="Все роли сайта сопоставлены"
            className="py-8"
          />
        )}
      </Section>

      <Section
        id="grants"
        title="Точечные права"
        aside="Человеку сильнее, чем роли; запрет сильнее разрешения"
      >
        {grants.length ? (
          <Table head={["Кому", "Право", "Где", "Заметка", ""]}>
            {grants.map((g) => (
              <tr key={g.id} className="border-b last:border-0">
                <td className={td}>
                  {g.subject === "role" ? (
                    <>роль «{roleName.get(g.subjectId) ?? g.subjectId}»</>
                  ) : (
                    (names.get(g.subjectId) ?? <span className="font-mono">{g.subjectId}</span>)
                  )}
                </td>
                <td className={td}>
                  <span className={g.effect === "allow" ? "text-success" : "text-ems-foreground"}>
                    {g.effect === "allow" ? "разрешено" : "запрещено"}
                  </span>{" "}
                  {EMS_PERMISSION_TITLE[g.permission]} — {EMS_OBJECT_TITLE[g.object]}
                </td>
                <td className={td}>
                  {g.scope === "all" ? "все отделы" : g.scope === "own" ? "свой отдел" : g.department}
                </td>
                <td className={`${td} text-muted-foreground`}>{g.note || "—"}</td>
                <td className={`${td} w-10`}>
                  <RemoveButton action={removeGrant} id={g.id} label="Снять право" />
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            Точечных прав нет: действуют права по умолчанию.
          </p>
        )}
        <GrantForm
          roles={assignable}
          people={members.map((m) => ({ discordId: m.discordId, name: m.name }))}
        />
        <p className="m-0 text-xs text-muted-foreground">
          Жёсткие запреты точечные права не обходят — их список ниже, в «Правах по умолчанию».
        </p>
      </Section>

      <Section id="conflicts" title="Два отдела" aside="Доступ — к обоим; поправьте роли в Discord">
        {conflicts.length ? (
          <Table head={["Участник", "Отделы"]}>
            {conflicts.map((m) => (
              <tr key={m.discordId} className="border-b last:border-0">
                <td className={td}>
                  {m.name} <span className="font-mono text-xs text-muted-foreground">{m.discordId}</span>
                </td>
                <td className={`${td} font-mono`}>{[...m.actor.departments].join(", ")}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyState
            icon={<CheckIcon strokeWidth={1.75} />}
            title="Ни у кого нет двух отделов"
            className="py-8"
          />
        )}
      </Section>

      <Section
        id="nicks"
        title="Ник не по формату"
        aside={
          <>
            Нужен вид <span className="font-mono text-foreground">ОТДЕЛ | Имя Фамилия | Static</span>
          </>
        }
      >
        {badNicks.length ? (
          <Table head={["Ник на сервере", "Discord", "Что не так"]}>
            {badNicks.map((m) => (
              <tr key={m.discordId} className="border-b last:border-0">
                <td className={td}>
                  {m.serverNick ?? <span className="text-muted-foreground">нет ника</span>}
                </td>
                <td className={`${td} text-muted-foreground`}>
                  @{m.username} <span className="font-mono text-xs">{m.discordId}</span>
                </td>
                <td className={td}>
                  {(m.nickIssues.split(",") as EmsNickIssue[]).map((i) => EMS_NICK_ISSUE_TEXT[i]).join(", ")}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyState icon={<CheckIcon strokeWidth={1.75} />} title="Все ники по формату" className="py-8" />
        )}
      </Section>

      <Section id="defaults" title="Права по умолчанию" aside="Из ТЗ §7.2–7.4, меняются только в коде">
        <h3 className="m-0 text-sm font-semibold">Жёсткие запреты — для всех, кроме техадминистраторов</h3>
        <ul className="m-0 grid gap-2 pl-5 text-sm">
          {EMS_HARD_RULES.map((r) => (
            <li key={r.id}>{r.text}</li>
          ))}
        </ul>
        <h3 className="m-0 text-sm font-semibold">Разрешено по умолчанию</h3>
        <ul className="m-0 grid gap-2 pl-5 text-sm">
          {EMS_DEFAULT_RULES.map((r) => (
            <li key={r.id}>
              {r.text} <span className="text-xs text-muted-foreground">{r.source}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 text-xs text-muted-foreground">
          Техадминистратору разрешено всё, даже то, что запрещают жёсткие запреты (№138); режим
          техадминистратора выключают в профиле. HighStaff отдела — роль High Staff вместе с ролью отдела; так
          же куратор, Head, Dep Head и инструктор, если их роль сопоставлена «по роли отдела». Средний состав
          HAD — отдел HAD без High Staff.
        </p>
      </Section>

      <Section
        id="history"
        title="Журнал изменений прав"
        aside={
          <Link href="/admin/audit?type=rights" className="text-amber-300">
            Весь журнал
          </Link>
        }
      >
        {history.length ? (
          <ul className="m-0 grid list-none gap-2 p-0 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-3">
                <span className="font-mono text-xs text-muted-foreground">{formatMsk(h.at)}</span>
                <span>{h.summary}</span>
                <span className="text-muted-foreground">
                  — {h.actorId ? (names.get(h.actorId) ?? people.get(h.actorId) ?? h.actorId) : "бот EMS"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Изменений ещё не было.</p>
        )}
      </Section>
    </>
  );
}

function Missing({ id }: { id: string }) {
  return (
    <span className="text-ems-foreground">
      удалена с сервера <span className="font-mono text-xs">{id}</span>
    </span>
  );
}
