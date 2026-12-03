import { canOpen, EMS_NICK_ISSUE_TEXT, type EmsNickIssue } from "@shelby/core/site";
import {
  countEmsMembers,
  EMS_SETTING,
  getEmsSetting,
  listEmsNickIssues,
  listEmsRoles,
} from "@shelby/db/site";
import { EmptyState } from "@shelby/ui/empty-state";
import { BotIcon, CheckIcon } from "lucide-react";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { EmployeeRoleForm } from "./employee-role-form";

export const metadata: Metadata = { title: "Роли и права" };

/**
 * Ж2 «Роли и права», этап 2: роль сотрудника EMS и список ников не по формату.
 * Таблица «роль Discord → роль сайта», точечные права и журнал — этап 3.
 */
export default async function AdminRolesPage() {
  const viewer = await getViewer();
  const page = pageByPath("/admin/roles");
  if (!canOpen(viewer.access, page.audience)) {
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  }

  const db = getDb();
  const [roles, current, members, badNicks] = await Promise.all([
    listEmsRoles(db),
    getEmsSetting<string>(db, EMS_SETTING.employeeRoleId),
    countEmsMembers(db),
    listEmsNickIssues(db),
  ]);

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        overline="Ж2"
        title={page.title}
        lead="Кто на сервере EMS — сотрудник, и чей ник не по формату. Таблица ролей сайта и точечные права появятся на этапе 3."
      />

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Сотрудники EMS</h2>
          <span className="text-sm text-muted-foreground">
            На сервере EMS: <span className="font-mono text-foreground">{members}</span>
          </span>
        </div>
        {roles.length ? (
          <EmployeeRoleForm
            roles={roles.map((r) => ({ roleId: r.roleId, name: r.name, managed: r.managed }))}
            current={current}
          />
        ) : (
          <EmptyState icon={<BotIcon strokeWidth={1.75} />} title="Бот EMS ещё не сверял сервер">
            Роли появятся здесь после первого запуска бота EMS: pnpm ems:dev.
          </EmptyState>
        )}
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Ник не по формату</h2>
          <span className="text-sm text-muted-foreground">
            Нужен вид <span className="font-mono text-foreground">ОТДЕЛ | Имя Фамилия | Static</span>
          </span>
        </div>
        {badNicks.length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="h-10 px-3 font-medium">Ник на сервере</th>
                  <th className="h-10 px-3 font-medium">Discord</th>
                  <th className="h-10 px-3 font-medium">Что не так</th>
                </tr>
              </thead>
              <tbody>
                {badNicks.map((m) => (
                  <tr key={m.discordId} className="border-b last:border-0">
                    <td className="h-11 px-3">
                      {m.serverNick ?? <span className="text-muted-foreground">нет ника</span>}
                    </td>
                    <td className="h-11 px-3 text-muted-foreground">
                      @{m.username} <span className="font-mono text-xs">{m.discordId}</span>
                    </td>
                    <td className="h-11 px-3">
                      {(m.nickIssues.split(",") as EmsNickIssue[])
                        .map((i) => EMS_NICK_ISSUE_TEXT[i])
                        .join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<CheckIcon strokeWidth={1.75} />} title="Все ники по формату" className="py-8" />
        )}
      </section>
    </>
  );
}
