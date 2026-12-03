"use client";

import { Button } from "@shelby/ui/button";
import { useActionState } from "react";
import { saveEmployeeRole, type SaveState } from "./actions";

/** Выбор роли «сотрудник EMS» из ролей сервера (кэш бота EMS). */
export function EmployeeRoleForm({
  roles,
  current,
}: {
  roles: { roleId: string; name: string; managed: boolean }[];
  current: string | null;
}) {
  const [state, action, pending] = useActionState<SaveState, FormData>(saveEmployeeRole, null);
  return (
    <form action={action} className="grid max-w-[480px] gap-3">
      <label className="grid gap-1.5">
        <span className="text-sm font-medium">Роль сотрудника EMS</span>
        <select
          name="roleId"
          defaultValue={current ?? ""}
          className="h-10 rounded-md border border-input bg-muted px-3 text-[15px] text-foreground"
        >
          <option value="">Не выбрана — кабинет закрыт</option>
          {roles
            .filter((r) => !r.managed)
            .map((r) => (
              <option key={r.roleId} value={r.roleId}>
                {r.name}
              </option>
            ))}
        </select>
        <span className="text-xs text-muted-foreground">
          С этой ролью человек на сервере EMS — сотрудник: открываются кабинет и отделы. Снимут роль — доступ
          закроется сразу.
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Сохраняем" : "Сохранить роль"}
        </Button>
        {state ? (
          <span role="status" className={`text-sm ${state.ok ? "text-success" : "text-ems-foreground"}`}>
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
