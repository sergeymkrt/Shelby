"use client";

import {
  CONTRACT_SPECS,
  contractTemplateExample,
  FAMILY_RANKS,
  TIMEZONE_CHOICES,
  type FamilyField,
  type FamilyFieldValue,
  type FamilySection,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type * as React from "react";
import { useEffect, useState, useTransition } from "react";
import { saveFamilySection } from "@/lib/family-actions";
import { COLORS, type NotifyKind, WEEKDAY_LABELS } from "@shelby/core";
import { ColorInput, LogOffInput, TemplateInput } from "./notify-input";
import { AutomodInput, ChipsSelect, LadderInput } from "./automod-input";
import type { AutomodFilter } from "@shelby/core";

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
const CHANNEL_ICON: Record<number, string> = { 0: "#", 2: "🔊 ", 4: "📁 ", 5: "📢 ", 15: "💬 " };
const CONTRACT_CHOICES: Record<string, string> = {
  staticId: "по Static ID",
  memberId: "по Discord ID",
  prefix: "перед числом",
  suffix: "после числа",
  "en-US": "1,234,567",
  "ru-RU": "1 234 567",
  "de-DE": "1.234.567",
  none: "1234567",
};

/** Поле настроек контрактов: вид ввода — по SPECS бота. */
function ContractInput({
  field,
  value,
  onChange,
  channels,
}: {
  field: FamilyField;
  value: FamilyFieldValue;
  onChange: (v: FamilyFieldValue) => void;
  channels: FamilyChannelOption[];
}) {
  const spec = CONTRACT_SPECS[field.prop as keyof typeof CONTRACT_SPECS];
  switch (spec.kind) {
    case "bool":
      return (
        <span className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value as boolean}
            onChange={(e) => onChange(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span className="text-sm">{value ? "Да" : "Нет"}</span>
        </span>
      );
    case "channel":
      return (
        <ChannelSelect
          field={{ ...field, channelTypes: [0, 5], clearable: "Не задан" }}
          value={value as string}
          onChange={onChange}
          channels={channels}
        />
      );
    case "color":
      return (
        <span className="flex items-center gap-2">
          <input
            type="color"
            value={value as string}
            onChange={(e) => onChange(e.target.value)}
            aria-label={field.label}
            className="h-10 w-14 cursor-pointer rounded-md border border-input bg-muted p-1"
          />
          <input
            value={value as string}
            onChange={(e) => onChange(e.target.value)}
            maxLength={7}
            aria-label={`${field.label}, HEX`}
            className={`${control} max-w-32 font-mono`}
          />
        </span>
      );
    case "choice":
      return (
        <select value={value as string} onChange={(e) => onChange(e.target.value)} className={control}>
          {spec.choices!.map((c) => (
            <option key={c} value={c}>
              {CONTRACT_CHOICES[c] ?? c}
            </option>
          ))}
        </select>
      );
    case "int":
      return (
        <input
          type="number"
          min={spec.min}
          max={spec.max}
          inputMode="numeric"
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
          className={`${control} max-w-40 font-mono`}
        />
      );
    default: {
      const example =
        spec.kind === "template" || spec.kind === "filename"
          ? contractTemplateExample(field.prop!, value as string)
          : null;
      return (
        <span className="grid gap-1">
          {field.prop === "panel_description" ? (
            <textarea
              value={value as string}
              maxLength={spec.max}
              rows={4}
              onChange={(e) => onChange(e.target.value)}
              className="w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px] text-foreground"
            />
          ) : (
            <input
              value={value as string}
              maxLength={spec.max}
              onChange={(e) => onChange(e.target.value)}
              className={`${control} ${spec.kind === "str" ? "" : "font-mono"}`}
            />
          )}
          {spec.kind === "template" || spec.kind === "filename" ? (
            <span className="text-xs text-muted-foreground">
              Пример:{" "}
              {example === null ? (
                <span className="text-ems-foreground">в шаблоне неизвестная подстановка</span>
              ) : (
                <code className="font-mono text-foreground">{example}</code>
              )}
            </span>
          ) : null}
        </span>
      );
    }
  }
}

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

/** Несколько людей по Discord ID: выбор из участников сервера или ID вручную. */
function UsersInput({
  value,
  onChange,
  members,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  members: FamilyMemberOption[];
}) {
  const [manual, setManual] = useState("");
  const byId = new Map(members.map((m) => [m.discordId, m.name]));
  const add = (id: string) => {
    const clean = id.trim();
    if (clean && !value.includes(clean)) onChange([...value, clean]);
  };
  return (
    <div className="grid gap-2">
      {value.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {value.map((id) => (
            <li
              key={id}
              className="inline-flex items-center gap-1.5 rounded-full border bg-muted py-1 pr-1 pl-3 text-sm"
            >
              {byId.get(id) ?? "Нет на сервере"}
              <span className="font-mono text-xs text-muted-foreground">{id}</span>
              <button
                type="button"
                aria-label={`Убрать ${byId.get(id) ?? id}`}
                onClick={() => onChange(value.filter((v) => v !== id))}
                className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <XIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <span className="text-sm text-muted-foreground">Никого.</span>
      )}
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <select
          value=""
          onChange={(e) => add(e.target.value)}
          className={control}
          aria-label="Добавить участника"
        >
          <option value="">Добавить участника…</option>
          {members
            .filter((m) => !value.includes(m.discordId))
            .map((m) => (
              <option key={m.discordId} value={m.discordId}>
                {m.name}
              </option>
            ))}
        </select>
        <span className="flex gap-2">
          <input
            value={manual}
            inputMode="numeric"
            placeholder="или Discord ID"
            aria-label="Discord ID"
            onChange={(e) => setManual(e.target.value.replace(/\D/g, ""))}
            className={`${control} font-mono sm:w-52`}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!/^\d{15,20}$/.test(manual)}
            onClick={() => {
              add(manual);
              setManual("");
            }}
          >
            Добавить
          </Button>
        </span>
      </div>
    </div>
  );
}

const channelChips = (options: FamilyOptions) =>
  options.channels
    .filter((c) => c.type !== 4)
    .map((c) => ({
      id: c.channelId,
      label: `${c.parentName ? `${c.parentName} / ` : ""}${CHANNEL_ICON[c.type] ?? "#"}${c.name}`,
    }));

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
  values,
}: {
  field: FamilyField;
  value: FamilyFieldValue;
  onChange: (v: FamilyFieldValue) => void;
  options: FamilyOptions;
  familyRoleId: string | null;
  /** Все значения раздела: предпросмотру приветствия нужен текст из соседнего поля. */
  values: Record<string, FamilyFieldValue>;
}) {
  switch (field.kind) {
    case "color":
      return (
        <ColorInput
          value={value as string}
          onChange={onChange}
          label={field.label}
          emptyLabel={field.clearable}
          fallback={COLORS.info}
        />
      );
    case "timezone": {
      const v = value as string;
      return (
        <select value={v} onChange={(e) => onChange(e.target.value)} className={`${control} max-w-80`}>
          {TIMEZONE_CHOICES.includes(v) ? null : <option value={v}>{v}</option>}
          {TIMEZONE_CHOICES.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
      );
    }
    case "template":
      return (
        <TemplateInput
          kind={field.prop as NotifyKind}
          value={value as Record<string, string>}
          onChange={onChange}
          welcomeText={typeof values.welcome_dm_text === "string" ? values.welcome_dm_text : undefined}
        />
      );
    case "log-off":
      return <LogOffInput category={field.prop!} value={value as string[]} onChange={onChange} />;
    case "channels":
      return (
        <ChipsSelect
          value={value as string[]}
          onChange={onChange}
          options={channelChips(options)}
          placeholder="Добавить канал…"
        />
      );
    case "automod":
      return (
        <AutomodInput
          filter={field.prop as AutomodFilter}
          value={value as Record<string, unknown>}
          onChange={onChange}
          roles={options.roles.map((r) => ({ id: r.roleId, label: r.name }))}
          channels={channelChips(options)}
        />
      );
    case "ladder":
      return <LadderInput value={value as Record<string, unknown>} onChange={onChange} />;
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
          placeholder={field.clearable ?? "Выберите роль"}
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
    case "contract":
      return <ContractInput field={field} value={value} onChange={onChange} channels={options.channels} />;
    case "number":
      return (
        <input
          type="number"
          min={field.min}
          max={field.max}
          inputMode="numeric"
          value={value as string}
          placeholder={field.clearable}
          onChange={(e) => onChange(e.target.value)}
          className={`${control} max-w-40 font-mono`}
        />
      );
    case "line":
      return (
        <input
          value={value as string}
          maxLength={field.maxLength}
          onChange={(e) => onChange(e.target.value)}
          className={control}
        />
      );
    case "words":
      return (
        <textarea
          value={value as string}
          rows={6}
          onChange={(e) => onChange(e.target.value)}
          placeholder={"слово\nначало*\nфраза из слов"}
          className="w-full rounded-md border border-input bg-muted px-3 py-2 font-mono text-sm text-foreground"
        />
      );
    case "users":
      return <UsersInput value={value as string[]} onChange={onChange} members={options.members} />;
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
    case "weekday":
      return (
        <select
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
          className={`${control} max-w-48`}
        >
          {WEEKDAY_LABELS.map((d, i) => (
            <option key={d} value={String(i + 1)}>
              {d}
            </option>
          ))}
        </select>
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

  // Несохранённые правки: браузер переспросит перед уходом со страницы.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await saveFamilySection(section.key, values, initial);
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
            values={values}
          />
          {field.hint ? <span className="text-xs text-muted-foreground">{field.hint}</span> : null}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !dirty} aria-busy={pending || undefined}>
          {pending ? "Сохраняем" : "Сохранить"}
        </Button>
        {dirty && !pending ? (
          <>
            <Button type="button" variant="ghost" onClick={() => setValues(initial)}>
              Отменить
            </Button>
            {result ? null : <span className="text-sm text-primary">Есть несохранённые изменения</span>}
          </>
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
