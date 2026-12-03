import { EMS_NICK_ISSUE_TEXT, type EmsNickIssue } from "@shelby/core/site";
import { listEmsRoles } from "@shelby/db/site";
import { Avatar } from "@shelby/ui/avatar";
import type { Metadata } from "next";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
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
  hint,
  mono,
}: {
  label: string;
  value: string | null;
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
        {value ?? "не указано в нике"}
      </div>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** А4 «Профиль», этап 2: всё из Discord и ника на сервере EMS, только чтение. */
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
  const hint = "Меняется в нике на сервере EMS";

  return (
    <>
      <PageHead
        overline="А4"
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
                  label="Отдел в нике"
                  value={member.nickPrefix}
                  hint="Отдел и права определяют роли, не ник"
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
          <p className="m-0 text-sm text-muted-foreground">
            Отдел и должность по ролям сайт покажет, когда руководство сопоставит роли Discord с ролями сайта.
            {!viewer.employeeRoleSet ? " Роль сотрудника EMS в настройках сайта ещё не выбрана." : ""}
          </p>
        </Card>
      ) : null}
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
