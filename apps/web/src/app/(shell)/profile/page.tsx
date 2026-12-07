import {
  type EmsActor,
  EMS_NICK_ISSUE_TEXT,
  EMS_SITE_ROLE_INFO,
  type EmsNickIssue,
  hasDepartmentConflict,
  REMINDERS,
} from "@shelby/core/site";
import { getReminderPrefs, listEmsRoles, getEmsRank } from "@shelby/db/site";
import { Avatar } from "@shelby/ui/avatar";
import type { Metadata } from "next";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { ReminderPrefs } from "@/components/profile/reminder-prefs";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { positionTitles } from "@/lib/home";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Профиль" };

const dateFmt = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "Europe/Moscow" });

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid content-start gap-4 rounded-xl border bg-card p-5">
      <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">{title}</h2>
      {children}
    </section>
  );
}

function Field({
  label,
  value,
  empty = "не указано в нике",
  hint,
  mono,
}: {
  label: string;
  value: string | null;
  empty?: string;
  hint?: string;
  mono?: boolean;
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div
        className={`flex min-h-10 items-center rounded-md border border-input bg-muted px-3 text-[15px] ${mono ? "font-mono" : ""} ${value ? "" : "text-muted-foreground"}`}
        aria-readonly="true"
      >
        {value ?? empty}
      </div>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** Роли сайта человека строками: «Отдел PM», «Head PM», «HighStaff», «Chief Doctor». */
function siteRoles(actor: EmsActor): string[] {
  const out = [...actor.departments].map((d) => `Отдел ${d}`);
  for (const [d, set] of actor.positions)
    for (const p of set) out.push(`${EMS_SITE_ROLE_INFO[p].title} ${d}`);
  if (actor.highStaff) out.push(EMS_SITE_ROLE_INFO.high_staff.title);
  for (const r of ["cd", "dcd", "acd", "therapist"] as const)
    if (actor[r]) out.push(EMS_SITE_ROLE_INFO[r].title);
  return out;
}

/** А4 «Профиль»: всё из Discord и ника на сервере EMS (только чтение), роли сайта — по ролям там же (Ж2), настройки напоминаний. */
export default async function ProfilePage() {
  const viewer = await getViewer();
  if (!viewer.access.signedIn || !viewer.profile) {
    return <Denied page={pageByPath("/profile")} signedIn={false} path="/profile" />;
  }
  const { member, profile, access } = viewer;
  const onServer = member !== null && member.leftAt === null;
  const roleNames = onServer
    ? new Map((await listEmsRoles(getDb())).map((r) => [r.roleId, r] as const))
    : new Map<string, never>();
  const roles = onServer
    ? member.roleIds
        .map((id) => roleNames.get(id))
        .filter((r) => r !== undefined)
        .sort((a, b) => b.position - a.position)
    : [];
  const issues = onServer && member.nickIssues ? (member.nickIssues.split(",") as EmsNickIssue[]) : [];
  const departments = viewer.actor ? [...viewer.actor.departments] : [];
  const titles = positionTitles(viewer);
  const position = titles.length
    ? titles.join(", ")
    : viewer.actor?.employee
      ? `Сотрудник ${departments.join(", ") || "EMS"}`
      : null;
  const hint = "Меняется в нике на сервере EMS";
  const [stored, rank] = await Promise.all([
    getReminderPrefs(getDb(), viewer.discordId!),
    getEmsRank(getDb(), viewer.discordId!),
  ]);
  const prefs = Object.fromEntries(
    REMINDERS.map((r) => [r, stored.get(r) ?? { site: true, discord: true }]),
  ) as React.ComponentProps<typeof ReminderPrefs>["prefs"];

  return (
    <>
      <PageHead
        title="Профиль"
        lead="Имя и Static берутся из вашего ника на сервере EMS, доступ — из ролей там же. На сайте их не изменить."
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Discord">
          <div className="flex items-center gap-4">
            <Avatar
              src={profile.avatarUrl}
              initials={profile.initials}
              className="size-16 [&_span]:text-lg"
            />
            <div className="grid min-w-0 gap-1">
              <span className="truncate font-display text-[17px] font-semibold">{profile.nick}</span>
              {member ? (
                <span className="truncate text-sm text-muted-foreground">@{member.username}</span>
              ) : null}
              <span className="font-mono text-xs text-muted-foreground">ID {viewer.discordId}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {access.ems ? <Pill tone="success">Сотрудник EMS</Pill> : null}
            {access.admin ? <Pill tone="primary">Техадминистратор</Pill> : null}
          </div>
        </Card>

        <Card title="Сервер EMS">
          {!member ? (
            <p className="m-0 text-sm text-muted-foreground">
              Вас нет на сервере EMS. Если вы сотрудник, зайдите на сервер: данные появятся здесь в течение
              минуты.
            </p>
          ) : !onServer ? (
            <p className="m-0 text-sm text-muted-foreground">
              Вы вышли с сервера EMS {member.leftAt ? dateFmt.format(member.leftAt) : ""}. Доступ к кабинету
              закрыт.
            </p>
          ) : (
            <>
              {issues.length ? (
                <p role="note" className="m-0 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm">
                  Ник не по формату: {issues.map((i) => EMS_NICK_ISSUE_TEXT[i]).join(", ")}. Нужен вид{" "}
                  <span className="font-mono">ОТДЕЛ | Имя Фамилия | Static</span>.
                </p>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Имя" value={member.firstName} hint={hint} />
                <Field label="Фамилия" value={member.lastName} hint={hint} />
                <Field label="Static ID" value={member.staticId} hint={hint} mono />
                <Field
                  label="Отдел"
                  value={departments.join(", ") || null}
                  empty="роли отдела нет"
                  hint="По ролям на сервере EMS"
                />
                <Field
                  label="Должность"
                  value={position}
                  empty="роли сотрудника нет"
                  hint="По ролям на сервере EMS"
                />
                <Field
                  label="Ранг"
                  value={rank === null ? null : String(rank)}
                  empty="не выдан"
                  hint="Выставляет старший состав после кадрового аудита"
                  mono
                />
              </div>
            </>
          )}
        </Card>
      </div>

      {onServer ? (
        <Card title="Роли на сервере EMS">
          {roles.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {roles.map((r) => (
                <li key={r.roleId}>
                  <span className="inline-flex h-7 items-center rounded-full border px-3 text-[13px]">
                    {r.name}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Ролей нет.</p>
          )}
        </Card>
      ) : null}

      {onServer && viewer.actor ? (
        <Card title="Роли на сайте">
          {viewer.actor.employee && siteRoles(viewer.actor).length ? (
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {siteRoles(viewer.actor).map((r) => (
                <li key={r}>
                  <span className="inline-flex h-7 items-center rounded-full border border-primary/40 px-3 text-[13px]">
                    {r}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {hasDepartmentConflict(viewer.actor) ? (
            <p role="note" className="m-0 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm">
              У вас роли двух отделов. Доступ открыт к обоим; попросите руководство оставить один.
            </p>
          ) : null}
          <p className="m-0 text-sm text-muted-foreground">
            {!viewer.employeeRoleSet
              ? "Роль сотрудника EMS ещё не сопоставлена с ролью Discord: техадминистратор настраивает это в «Ролях и правах»."
              : !viewer.actor.employee
                ? "У вас нет роли сотрудника EMS на сервере: кабинет EMS закрыт."
                : "Отдел, должность и права берутся из ролей на сервере EMS. Снимут роль — доступ изменится сразу."}
          </p>
        </Card>
      ) : null}

      <Card title="Уведомления">
        <ReminderPrefs prefs={prefs} />
      </Card>
    </>
  );
}

function Pill({ tone, children }: { tone: "success" | "primary"; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex h-7 items-center gap-2 rounded-full border px-3 text-[13px] ${
        tone === "success" ? "border-success/40 text-success" : "border-primary/40 text-primary"
      }`}
    >
      <span
        aria-hidden
        className={`size-2 rounded-full ${tone === "success" ? "bg-success" : "bg-primary"}`}
      />
      {children}
    </span>
  );
}
