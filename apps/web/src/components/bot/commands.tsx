"use client";

import { COMMAND_MODULE_LABELS, COMMAND_REPLY_VARS, COLORS, DEFAULT_COMMAND_REPLY } from "@shelby/core";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { EmbedPreview } from "@/components/discord/embed-preview";
import { ChipsSelect, type ChipOption } from "@/components/family/automod-input";
import { ColorInput } from "@/components/family/notify-input";
import type { CommandItem } from "@/lib/bot-panel";
import { saveCommand } from "@/lib/command-actions";

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";

type State = "all" | "on" | "off" | "limited";

const limited = (c: CommandItem) => c.channels.length > 0 || c.cooldown > 0 || c.roles.length > 0;

/** Реестр команд: поиск, фильтры по категории и состоянию, карточка с правилами. */
export function Commands({
  commands,
  roles,
  channels,
}: {
  commands: CommandItem[];
  roles: ChipOption[];
  channels: ChipOption[];
}) {
  const [query, setQuery] = useState("");
  const [module, setModule] = useState("");
  const [state, setState] = useState<State>("all");
  const [open, setOpen] = useState<string | null>(null);
  const modules = useMemo(() => [...new Set(commands.map((c) => c.module))].sort(), [commands]);
  const q = query.trim().toLowerCase().replace(/^\//, "");
  const shown = commands.filter(
    (c) =>
      (!q || c.name.includes(q) || c.description.toLowerCase().includes(q)) &&
      (!module || c.module === module) &&
      (state === "all" ||
        (state === "on" && c.enabled) ||
        (state === "off" && !c.enabled) ||
        (state === "limited" && limited(c))),
  );
  if (!commands.length)
    return (
      <p className="m-0 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        Реестр команд пуст: бот присылает его при запуске. Запустите бота и обновите страницу.
      </p>
    );
  return (
    <section className="grid gap-4" aria-labelledby="commands-head">
      <h2 id="commands-head" className="sr-only">
        Реестр команд
      </h2>
      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск: имя или описание"
          aria-label="Поиск команд"
          className={`${control} max-w-72`}
        />
        <select
          value={module}
          onChange={(e) => setModule(e.target.value)}
          aria-label="Категория"
          className={`${control} max-w-56`}
        >
          <option value="">Все категории</option>
          {modules.map((m) => (
            <option key={m} value={m}>
              {COMMAND_MODULE_LABELS[m] ?? m}
            </option>
          ))}
        </select>
        <select
          value={state}
          onChange={(e) => setState(e.target.value as State)}
          aria-label="Состояние"
          className={`${control} max-w-48`}
        >
          <option value="all">Все</option>
          <option value="on">Включены</option>
          <option value="off">Выключены</option>
          <option value="limited">С ограничениями</option>
        </select>
        <span className="self-center text-sm text-muted-foreground">
          {shown.length} из {commands.length}
        </span>
      </div>
      <ul className="m-0 grid list-none gap-2 p-0">
        {shown.map((c) => (
          <li key={c.name} className="rounded-xl border bg-card">
            <button
              type="button"
              onClick={() => setOpen(open === c.name ? null : c.name)}
              aria-expanded={open === c.name}
              className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left"
            >
              <code className="font-mono text-sm font-semibold">/{c.name}</code>
              <span className="text-sm text-muted-foreground">{c.description}</span>
              <span className="ml-auto flex flex-wrap gap-1.5 text-xs">
                <span className="rounded-full bg-muted px-2 py-0.5">
                  {COMMAND_MODULE_LABELS[c.module] ?? c.module}
                </span>
                {!c.enabled ? (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-ems-foreground">выключена</span>
                ) : null}
                {c.roles.length ? (
                  <span className="rounded-full bg-muted px-2 py-0.5">роли: {c.roles.length}</span>
                ) : null}
                {c.channels.length ? (
                  <span className="rounded-full bg-muted px-2 py-0.5">каналы: {c.channels.length}</span>
                ) : null}
                {c.cooldown ? (
                  <span className="rounded-full bg-muted px-2 py-0.5">{c.cooldown} сек.</span>
                ) : null}
              </span>
            </button>
            {open === c.name ? <CommandCard command={c} roles={roles} channels={channels} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CommandCard({
  command: c,
  roles,
  channels,
}: {
  command: CommandItem;
  roles: ChipOption[];
  channels: ChipOption[];
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(c.enabled);
  const [chs, setChs] = useState(c.channels);
  const [cooldown, setCooldown] = useState(String(c.cooldown));
  const [rls, setRls] = useState(c.roles);
  const [reply, setReply] = useState(c.reply);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const r = reply ?? { ...DEFAULT_COMMAND_REPLY, color: "" };
  const sample = { command: `/${c.name}`, reason: `Команда /${c.name} выключена.`, user: "@участник" };
  const fill = (t: string) =>
    t.replace(/\{(\w+)\}/g, (m, k: string) => sample[k as keyof typeof sample] ?? m);
  const save = () =>
    start(async () => {
      const res = await saveCommand(c.name, { enabled, channels: chs, cooldown, reply, roles: rls });
      setResult(res);
      if (res.ok) router.refresh();
    });
  return (
    <div className="grid gap-4 border-t px-4 py-4">
      {c.options.length ? (
        <dl className="m-0 grid gap-1 text-sm">
          <dt className="font-medium">Параметры</dt>
          {c.options.map((o) => (
            <dd key={o.name} className="m-0 text-muted-foreground">
              <code className="font-mono text-foreground">{o.name}</code>
              {o.required ? "" : " (необязательный)"} — {o.description}
            </dd>
          ))}
        </dl>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Без параметров.</p>
      )}
      {c.locked ? (
        <p className="m-0 text-sm text-muted-foreground">
          Служебную команду нельзя выключить или ограничить: без неё не вернуть доступ к боту.
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="size-4 accent-primary"
            />
            {enabled ? "Команда включена" : "Команда выключена"}
          </label>
          <div className="grid gap-1">
            <span className="text-sm font-medium">Роли</span>
            <ChipsSelect
              value={rls}
              onChange={setRls}
              options={roles}
              placeholder="Добавить роль…"
              empty="Обычные права команды."
            />
            <span className="text-xs text-muted-foreground">
              Выбраны роли — команду используют только они (и владелец, и «Администратор»), вместо обычной
              проверки.
            </span>
          </div>
          <div className="grid gap-1">
            <span className="text-sm font-medium">Каналы</span>
            <ChipsSelect
              value={chs}
              onChange={setChs}
              options={channels}
              placeholder="Добавить канал…"
              empty="Любой канал."
            />
          </div>
          <label className="grid gap-1">
            <span className="text-sm font-medium">Задержка между вызовами, секунд</span>
            <input
              type="number"
              min={0}
              value={cooldown}
              onChange={(e) => setCooldown(e.target.value)}
              className={`${control} max-w-40 font-mono`}
            />
            <span className="text-xs text-muted-foreground">
              Для каждого человека отдельно; 0 — без задержки.
            </span>
          </label>
          <div className="grid gap-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={reply !== null}
                onChange={(e) => setReply(e.target.checked ? { ...DEFAULT_COMMAND_REPLY, color: "" } : null)}
                className="size-4 accent-primary"
              />
              Свой ответ, когда команда недоступна
            </label>
            {reply ? (
              <div className="grid gap-3">
                <input
                  value={r.title}
                  maxLength={256}
                  onChange={(e) => setReply({ ...r, title: e.target.value })}
                  aria-label="Заголовок ответа"
                  className={control}
                />
                <textarea
                  value={r.text}
                  rows={3}
                  maxLength={2000}
                  onChange={(e) => setReply({ ...r, text: e.target.value })}
                  aria-label="Текст ответа"
                  className="w-full rounded-md border border-input bg-muted px-3 py-2 text-[15px] text-foreground"
                />
                <ColorInput
                  value={r.color}
                  onChange={(v) => setReply({ ...r, color: v })}
                  label="Цвет ответа"
                  emptyLabel="По умолчанию"
                  fallback={COLORS.warning}
                />
                <p className="m-0 text-xs text-muted-foreground">
                  Переменные:{" "}
                  {Object.entries(COMMAND_REPLY_VARS)
                    .map(([k, v]) => `{${k}} — ${v}`)
                    .join(", ")}
                  .
                </p>
              </div>
            ) : null}
            <EmbedPreview
              message={{
                embeds: [
                  {
                    title: fill(r.title),
                    description: fill(r.text),
                    color: /^#[0-9a-f]{6}$/i.test(r.color) ? parseInt(r.color.slice(1), 16) : COLORS.warning,
                    footer: { text: "Shelby" },
                  },
                ],
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={save} disabled={pending} aria-busy={pending || undefined}>
              {pending ? "Сохраняем" : "Сохранить"}
            </Button>
            {result ? (
              <span
                role={result.ok ? "status" : "alert"}
                className={`text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
              >
                {result.message}
              </span>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
