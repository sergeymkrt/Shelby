import {
  EMS_ENABLED,
  EMS_NICK_ISSUE_TEXT,
  type EmsNickIssue,
  hasDepartmentConflict,
  notificationGroupsFor,
} from "@shelby/core/site";
import { getEmsRank, getNotificationPrefs, receivedNotificationGroups } from "@shelby/db/site";
import { Avatar } from "@shelby/ui/avatar";
import type { Metadata } from "next";
import type * as React from "react";
import { Denied } from "@/components/denied";
import { NotificationPrefs } from "@/components/profile/notification-prefs";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { positionTitles } from "@/lib/home";
import { pageByPath } from "@/lib/pages";
import { setViewAsUser } from "@/lib/view-as-actions";
import { getViewer } from "@/lib/viewer";
import { SubmitButton } from "@/components/submit-button";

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
    <div className="grid content-start gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`text-[15px] ${mono ? "font-mono" : ""} ${value ? "" : "text-muted-foreground"}`}>
        {value ?? empty}
      </span>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** А4 «Профиль»: всё из Discord и ника на сервере EMS (только чтение), отдел и должность — по ролям там же (Ж2), настройки напоминаний. */
export default async function ProfilePage() {
  const viewer = await getViewer();
  if (!viewer.access.signedIn || !viewer.profile) {
    return <Denied page={pageByPath("/profile")} signedIn={false} path="/profile" />;
  }
  const { member, profile, access } = viewer;
  const onServer = member !== null && member.leftAt === null;
  const issues = onServer && member.nickIssues ? (member.nickIssues.split(",") as EmsNickIssue[]) : [];
  const departments = viewer.actor ? [...viewer.actor.departments] : [];
  const titles = positionTitles(viewer);
  const position = titles.length
    ? titles.join(", ")
    : viewer.actor?.employee
      ? `Сотрудник ${departments.join(", ") || "EMS"}`
      : null;
  const [stored, received, rank] = await Promise.all([
    getNotificationPrefs(getDb(), viewer.discordId!),
    receivedNotificationGroups(getDb(), viewer.discordId!),
    getEmsRank(getDb(), viewer.discordId!),
  ]);
  const groups = notificationGroupsFor(viewer.actor, { admin: access.admin, received });
  const prefs = Object.fromEntries(stored);

  return (
    <>
      <PageHead
        title="Профиль"
        lead={
          EMS_ENABLED
            ? "Имя и Static берутся из вашего ника на сервере EMS, доступ — из ролей там же. На сайте их не изменить."
            : "Имя и доступ берутся из Discord. На сайте их не изменить."
        }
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

        {/* EMS выключен (`EMS_ENABLED`) — карточки сервера EMS нет. */}
        {EMS_ENABLED && member ? (
          <Card title="Сервер EMS">
            {!onServer ? (
              <p className="m-0 text-sm text-muted-foreground">
                Вы вышли с сервера EMS {member.leftAt ? dateFmt.format(member.leftAt) : ""}. Доступ к кабинету
                закрыт.
              </p>
            ) : (
              <>
                {issues.length ? (
                  <p
                    role="note"
                    className="m-0 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm"
                  >
                    Ник не по формату: {issues.map((i) => EMS_NICK_ISSUE_TEXT[i]).join(", ")}. Нужен вид{" "}
                    <span className="font-mono">ОТДЕЛ | Имя Фамилия | Static</span>.
                  </p>
                ) : null}
                {viewer.actor && hasDepartmentConflict(viewer.actor) ? (
                  <p
                    role="note"
                    className="m-0 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm"
                  >
                    У вас роли двух отделов. Доступ открыт к обоим; попросите руководство оставить один.
                  </p>
                ) : null}
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Имя" value={member.firstName} />
                  <Field label="Фамилия" value={member.lastName} />
                  <Field label="Static ID" value={member.staticId} mono />
                  <Field label="Отдел" value={departments.join(", ") || null} empty="роли отдела нет" />
                  <Field label="Должность" value={position} empty="роли сотрудника нет" />
                  <Field
                    label="Ранг"
                    value={rank === null ? null : String(rank)}
                    empty="не выдан"
                    hint="Выставляет старший состав после кадрового аудита"
                  />
                </div>
              </>
            )}
          </Card>
        ) : null}
      </div>

      {viewer.realAdmin ? (
        <Card title="Режим техадминистратора">
          <form
            action={setViewAsUser.bind(null, !viewer.viewAsUser)}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <p className="m-0 max-w-prose text-sm text-muted-foreground">
              {viewer.viewAsUser
                ? "Выключен: сайт открыт вам только по ролям Discord, как обычному сотруднику."
                : "Включён: полный доступ ко всем разделам, отделам, заявкам и формам, даже к своим. Выключите, чтобы пользоваться сайтом по своим ролям Discord."}
            </p>
            <SubmitButton variant={viewer.viewAsUser ? "default" : "secondary"}>
              {viewer.viewAsUser ? "Включить" : "Выключить"}
            </SubmitButton>
          </form>
        </Card>
      ) : null}

      <Card title="Уведомления">
        <NotificationPrefs groups={groups} prefs={prefs} />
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
