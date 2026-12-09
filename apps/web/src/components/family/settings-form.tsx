"use client";

import { FAMILY_RANKS, type FamilyField, type FamilyFieldValue, type FamilySection } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { useState, useTransition } from "react";
import { saveFamilySection } from "@/lib/family-actions";

export interface FamilyRoleOption {
  roleId: string;
  name: string;
  color: number;
  assignable: boolean;
}
export interface FamilyChannelOption {
  channelId: string;
  name: string;
  type: number;
  parentName: string | null;
}
export interface FamilyMemberOption {
  discordId: string;
  name: string;
}

export interface FamilyOptions {
  roles: FamilyRoleOption[];
  channels: FamilyChannelOption[];
  members: FamilyMemberOption[];
}

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";
const CHANNEL_ICON: Record<number, string> = { 0: "#", 5: "📢 ", 15: "💬 " };

const hex = (color: number) => (color ? `#${color.toString(16).padStart(6, "0")}` : undefined);

function RoleSelect({
  value,
  onChange,
  roles,
  givenByBot,
  placeholder,
  exclude = [],
}: {
  value: string;
  onChange: (v: string) => void;
  roles: FamilyRoleOption[];
  givenByBot?: boolean;
  placeholder: string;
  exclude?: readonly string[];
}) {
  const missing = value && !roles.some((r) => r.roleId === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={control}>
      <option value="">{placeholder}</option>
      {missing ? <option value={value}>Роль удалена ({value})</option> : null}
      {roles
        .filter((r) => !exclude.includes(r.roleId) || r.roleId === value)
        .map((r) => (
          <option key={r.roleId} value={r.roleId} disabled={givenByBot && !r.assignable}>
            {r.name}
            {givenByBot && !r.assignable ? " — бот не может выдать" : ""}
          </option>
        ))}
    </select>
  );
}

function RolesInput({
  field,
  value,
  onChange,
  roles,
}: {
  field: FamilyField;
  value: string[];
  onChange: (v: string[]) => void;
  roles: FamilyRoleOption[];
}) {
  const byId = new Map(roles.map((r) => [r.roleId, r]));
  return (
    <div className="grid gap-2">
      {value.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {value.map((id) => {
            const role = byId.get(id);
            return (
              <li
                key={id}
                className="inline-flex items-center gap-1.5 rounded-full border bg-muted py-1 pr-1 pl-3 text-sm"
              >
                <span
                  aria-hidden
                  className="size-2.5 rounded-full bg-muted-foreground"
                  style={{ background: hex(role?.color ?? 0) }}
                />
                {role?.name ?? `Роль удалена (${id})`}
                <button
                  type="button"
                  aria-label={`Убрать ${role?.name ?? id}`}
                  onClick={() => onChange(value.filter((v) => v !== id))}
                  className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <XIcon className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="text-sm text-muted-foreground">Не заданы.</span>
      )}
      <RoleSelect
        value=""
        onChange={(id) => id && onChange([...value, id])}
        roles={roles}
        givenByBot={field.givenByBot}
        placeholder="Добавить роль…"
        exclude={value}
      />
    </div>
  );
}

function ChannelSelect({
  field,
  value,
  onChange,
  channels,
}: {
  field: FamilyField;
  value: string;
  onChange: (v: string) => void;
  channels: FamilyChannelOption[];
}) {
  const fits = channels.filter((c) => !field.channelTypes || field.channelTypes.includes(c.type));
  const missing = value && !fits.some((c) => c.channelId === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={control}>
      <option value="" disabled={!field.clearable}>
        {field.clearable ?? "Выберите канал"}
      </option>
      {missing ? <option value={value}>Канал удалён или не подходит ({value})</option> : null}
      {fits.map((c) => (
        <option key={c.channelId} value={c.channelId}>
          {c.parentName ? `${c.parentName} / ` : ""}
          {CHANNEL_ICON[c.type] ?? "#"}
          {c.name}
        </option>
      ))}
    </select>
  );
}

function FieldInput({
  field,
  value,
  onChange,
  options,
  familyRoleId,
}: {
  field: FamilyField;
  value: FamilyFieldValue;
  onChange: (v: FamilyFieldValue) => void;
  options: FamilyOptions;
  familyRoleId: string | null;
}) {
  switch (field.kind) {
    case "channel":
      return (
        <ChannelSelect
          field={field}
          value={value as string}
          onChange={onChange}
          channels={options.channels}
        />
      );
    case "role":
      return (
        <RoleSelect
          value={value as string}
          onChange={onChange}
          roles={options.roles}
          givenByBot={field.givenByBot}
          placeholder="Выберите роль"
        />
      );
    case "roles":
      return (
        <RolesInput
          field={field}
          value={value as string[]}
          onChange={onChange}
          roles={
            field.key === "family_extra_role_ids"
              ? options.roles.filter((r) => r.roleId !== familyRoleId)
              : options.roles
          }
        />
      );
    case "user": {
      const missing = value && !options.members.some((m) => m.discordId === value);
      return (
        <select value={value as string} onChange={(e) => onChange(e.target.value)} className={control}>
          <option value="">{field.clearable ? "Не задан" : "Выберите человека"}</option>
          {missing ? <option value={value as string}>Нет на сервере ({value as string})</option> : null}
          {options.members.map((m) => (
            <option key={m.discordId} value={m.discordId}>
              {m.name}
            </option>
          ))}
        </select>
      );
    }
    case "toggle":
      return (
        <span className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value as boolean}
            onChange={(e) => onChange(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span className="text-sm">{value ? "Включено" : "Выключено"}</span>
        </span>
      );
    case "text":
      return (
        <textarea
          value={value as string}
          maxLength={field.maxLength}
          rows={4}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px] text-foreground"
        />
      );
    case "time":
      return (
        <input
          type="time"
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
          className={`${control} max-w-40`}
        />
      );
    case "minutes":
      return (
        <input
          type="number"
          min={0}
          inputMode="numeric"
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
          className={`${control} max-w-40`}
        />
      );
    case "rank-roles": {
      const map = value as Record<string, string>;
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {FAMILY_RANKS.map(([key, title, emoji]) => (
            <label key={key} className="grid gap-1">
              <span className="text-sm text-muted-foreground">
                <span aria-hidden>{emoji} </span>
                {title}
              </span>
              <RoleSelect
                value={map[key] ?? ""}
                onChange={(id) => onChange({ ...map, [key]: id })}
                roles={options.roles}
                placeholder="Не показывать"
              />
            </label>
          ))}
        </div>
      );
    }
  }
}

/** Раздел настроек бота семьи: поля раздела, «Сохранить» пишет только изменённые. */
export function FamilySectionForm({
  section,
  initial,
  options,
  familyRoleId,
}: {
  section: FamilySection;
  initial: Record<string, FamilyFieldValue>;
  options: FamilyOptions;
  familyRoleId: string | null;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await saveFamilySection(section.key, values);
      setResult(res);
      if (res.ok) router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-5 rounded-xl border bg-card p-5">
      <header className="grid gap-1">
        <h2 id={`s-${section.key}`} className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
          {section.title}
        </h2>
        <p className="m-0 text-sm text-muted-foreground">{section.description}</p>
      </header>
      {section.fields.map((field) => (
        <div key={field.key} className="grid gap-1.5">
          <span className="text-sm font-medium">{field.label}</span>
          <FieldInput
            field={field}
            value={values[field.key]!}
            onChange={(v) => {
              setValues((prev) => ({ ...prev, [field.key]: v }));
              setResult(null);
            }}
            options={options}
            familyRoleId={familyRoleId}
          />
          {field.hint ? <span className="text-xs text-muted-foreground">{field.hint}</span> : null}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !dirty} aria-busy={pending || undefined}>
          {pending ? "Сохраняем" : "Сохранить"}
        </Button>
        {dirty && !pending ? (
          <Button type="button" variant="ghost" onClick={() => setValues(initial)}>
            Отменить
          </Button>
        ) : null}
        {result ? (
          <span
            role={result.ok ? "status" : "alert"}
            className={`text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
          >
            {result.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
