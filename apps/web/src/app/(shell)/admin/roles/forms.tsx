"use client";

import {
  EMS_DEPARTMENTS,
  EMS_OBJECT_TITLE,
  EMS_OBJECTS,
  EMS_PERMISSION_TITLE,
  EMS_PERMISSIONS,
  EMS_SITE_ROLE_INFO,
  EMS_SITE_ROLES,
  type EmsSiteRole,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import type * as React from "react";
import { useActionState, useEffect, useState } from "react";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { addGrant, addRoleMapping, deleteDiscordRole, type FormState, saveDiscordRole } from "./actions";

/**
 * После удачного сохранения React сбрасывает поля формы к начальным значениям; выбор, от которого
 * зависят другие поля, сбрасываем вместе с ними, иначе подсказки и поля разойдутся с тем, что видно.
 */
function useResetOnSuccess(state: FormState, reset: () => void) {
  useEffect(() => {
    if (state?.ok) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- сброс только при новом ответе сервера
  }, [state]);
}

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="grid content-start gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function Submit({ pending, children, state }: { pending: boolean; children: string; state: FormState }) {
  return (
    <div className="flex flex-wrap items-center gap-3 sm:col-span-full">
      <Button type="submit" disabled={pending}>
        {pending ? "Сохраняем" : children}
      </Button>
      {state ? (
        <span role="status" className={`text-sm ${state.ok ? "text-success" : "text-ems-foreground"}`}>
          {state.message}
        </span>
      ) : null}
    </div>
  );
}

export interface RoleOption {
  roleId: string;
  name: string;
}

/**
 * Роль сервера EMS по ID и названию: бота на сервере нет, названий ролей сайт сам не узнаёт. Роли, которые сайт
 * увидел у вошедших людей, уже есть в списке с названием-заглушкой — их переименовывают тем же ID.
 */
export function DiscordRoleForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(saveDiscordRole, null);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-3">
      <Field label="ID роли" hint="Настройки сервера → Роли → ⋯ → «Копировать ID роли» (режим разработчика).">
        <input name="roleId" required inputMode="numeric" className={control} />
      </Field>
      <Field label="Название, как в Discord">
        <input name="name" required maxLength={100} className={control} />
      </Field>
      <Submit pending={pending} state={state}>
        Сохранить роль
      </Submit>
    </form>
  );
}

/**
 * Строка списка ролей Discord (№137): переименовать на месте и убрать. Удаление снимает и строки «роль сайта», и
 * точечные права роли — поэтому сначала спрашиваем, сколько их.
 */
export function DiscordRoleRow({ role, uses }: { role: RoleOption; uses: number }) {
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const [state, action, pending] = useActionState<FormState, FormData>(saveDiscordRole, null);
  useResetOnSuccess(state, () => setMode("view"));
  const cell = "h-11 px-3 align-middle";
  return (
    <tr className="border-b last:border-0">
      <td className={cell}>
        {mode === "edit" ? (
          <form action={action} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="roleId" value={role.roleId} />
            <input
              name="name"
              required
              maxLength={100}
              defaultValue={role.name}
              autoFocus
              aria-label="Название роли"
              className={`${control} h-9 max-w-xs`}
            />
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Сохраняем" : "Сохранить"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode("view")}>
              Отмена
            </Button>
            {state && !state.ok ? (
              <span role="status" className="text-sm text-ems-foreground">
                {state.message}
              </span>
            ) : null}
          </form>
        ) : (
          role.name
        )}
      </td>
      <td className={`${cell} font-mono text-xs text-muted-foreground`}>{role.roleId}</td>
      <td className={`${cell} w-px whitespace-nowrap text-right`}>
        {mode === "delete" ? (
          <form action={deleteDiscordRole} className="flex items-center justify-end gap-2">
            <input type="hidden" name="roleId" value={role.roleId} />
            <span className="text-sm text-muted-foreground">
              {uses ? `Снимутся и ${uses} настроек с этой ролью.` : "Удалить роль?"}
            </span>
            <Button type="submit" size="sm" variant="destructive">
              Удалить
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode("view")}>
              Отмена
            </Button>
          </form>
        ) : mode === "view" ? (
          <span className="inline-flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Переименовать роль"
              title="Переименовать"
              onClick={() => setMode("edit")}
            >
              <PencilIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Удалить роль"
              title="Удалить"
              onClick={() => setMode("delete")}
            >
              <Trash2Icon />
            </Button>
          </span>
        ) : null}
      </td>
    </tr>
  );
}

/** Строка «роль Discord → роль сайта». */
export function RoleMapForm({ roles }: { roles: RoleOption[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addRoleMapping, null);
  const [siteRole, setSiteRole] = useState<EmsSiteRole>("employee");
  useResetOnSuccess(state, () => setSiteRole("employee"));
  const rule = EMS_SITE_ROLE_INFO[siteRole].department;
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-3">
      <Field label="Роль Discord">
        <select name="discordRoleId" required defaultValue="" className={control}>
          <option value="" disabled>
            Выберите роль
          </option>
          {roles.map((r) => (
            <option key={r.roleId} value={r.roleId}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Роль сайта" hint={EMS_SITE_ROLE_INFO[siteRole].hint}>
        <select
          name="siteRole"
          value={siteRole}
          onChange={(e) => setSiteRole(e.target.value as EmsSiteRole)}
          className={control}
        >
          {EMS_SITE_ROLES.map((r) => (
            <option key={r} value={r}>
              {EMS_SITE_ROLE_INFO[r].title}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="Отдел"
        hint={
          rule === "optional"
            ? "Общая роль — по роли отдела у человека (как HighStaff). Своя роль на каждый отдел — выберите отдел."
            : rule === "none"
              ? "У этой роли нет отдела."
              : undefined
        }
      >
        <select
          key={rule}
          name="department"
          disabled={rule === "none"}
          required={rule === "required"}
          defaultValue=""
          className={control}
        >
          <option value="" disabled={rule === "required"}>
            {rule === "required"
              ? "Выберите отдел"
              : rule === "optional"
                ? "По роли отдела у человека"
                : "Без отдела"}
          </option>
          {EMS_DEPARTMENTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </Field>
      <Submit pending={pending} state={state}>
        Добавить
      </Submit>
    </form>
  );
}

export interface PersonOption {
  discordId: string;
  name: string;
}

/** Точечное право человеку или роли Discord. */
export function GrantForm({ roles, people }: { roles: RoleOption[]; people: PersonOption[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addGrant, null);
  const [subject, setSubject] = useState<"user" | "role">("user");
  const [scope, setScope] = useState<"own" | "department" | "all">("own");
  useResetOnSuccess(state, () => {
    setSubject("user");
    setScope("own");
  });
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-3">
      <Field label="Кому">
        <select
          name="subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value as "user" | "role")}
          className={control}
        >
          <option value="user">Человеку</option>
          <option value="role">Роли Discord</option>
        </select>
      </Field>
      {subject === "user" ? (
        <Field label="Discord ID" hint="Можно начать вводить ник: подсказка из участников сервера EMS.">
          <input
            name="userId"
            required
            inputMode="numeric"
            list="ems-people"
            autoComplete="off"
            className={`${control} font-mono`}
          />
          <datalist id="ems-people">
            {people.map((p) => (
              <option key={p.discordId} value={p.discordId}>
                {p.name}
              </option>
            ))}
          </datalist>
        </Field>
      ) : (
        <Field label="Роль Discord">
          <select name="roleId" required defaultValue="" className={control}>
            <option value="" disabled>
              Выберите роль
            </option>
            {roles.map((r) => (
              <option key={r.roleId} value={r.roleId}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Разрешить или запретить">
        <select name="effect" defaultValue="allow" className={control}>
          <option value="allow">Разрешить</option>
          <option value="deny">Запретить</option>
        </select>
      </Field>
      <Field label="Действие">
        <select name="permission" required defaultValue="" className={control}>
          <option value="" disabled>
            Выберите действие
          </option>
          {EMS_PERMISSIONS.map((p) => (
            <option key={p} value={p}>
              {EMS_PERMISSION_TITLE[p]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Объект">
        <select name="object" required defaultValue="" className={control}>
          <option value="" disabled>
            Выберите объект
          </option>
          {EMS_OBJECTS.map((o) => (
            <option key={o} value={o}>
              {EMS_OBJECT_TITLE[o]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Где">
        <select
          name="scope"
          value={scope}
          onChange={(e) => setScope(e.target.value as typeof scope)}
          className={control}
        >
          <option value="own">В своём отделе</option>
          <option value="department">В выбранном отделе</option>
          <option value="all">Во всех отделах</option>
        </select>
      </Field>
      {scope === "department" ? (
        <Field label="Отдел">
          <select name="department" required defaultValue="" className={control}>
            <option value="" disabled>
              Выберите отдел
            </option>
            {EMS_DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <div className={scope === "department" ? "sm:col-span-2" : "sm:col-span-full"}>
        <Field label="Заметка" hint="Зачем выдано — видно в списке и журнале.">
          <input name="note" maxLength={255} className={control} />
        </Field>
      </div>
      <Submit pending={pending} state={state}>
        Сохранить право
      </Submit>
    </form>
  );
}
