"use server";

import { checkCommandRule, LOCKED_COMMANDS, ruleValue, Setting } from "@shelby/core";
import { canOpen } from "@shelby/core/site";
import { getSetting, saveFamilySettings } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { loadFamilyCheckContext } from "./family";
import { getViewer } from "./viewer";

export type CommandSaveResult = { ok: boolean; message: string };

export interface CommandInput {
  enabled: boolean;
  channels: string[];
  cooldown: number | string;
  reply: { title: string; text: string; color: string } | null;
  roles: string[];
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {};

/** Сохранить правило команды и роли доступа: бот видит сразу, правка — в лог настроек. */
export async function saveCommand(name: string, input: CommandInput): Promise<CommandSaveResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Менять команды могут только администраторы панели." };
  const db = getDb();
  const registry = await getSetting(db, Setting.COMMAND_REGISTRY);
  if (!Array.isArray(registry) || !registry.some((c) => (c as { name?: unknown })?.name === name))
    return { ok: false, message: "Такой команды нет в реестре бота." };
  const res = checkCommandRule(name, {
    enabled: input.enabled,
    channels: input.channels,
    cooldown_sec: input.cooldown === "" ? 0 : input.cooldown,
    reply: input.reply,
  });
  if ("error" in res) return { ok: false, message: res.error };
  const ctx = await loadFamilyCheckContext();
  for (const id of res.value.channels)
    if (!ctx.channels.has(id)) return { ok: false, message: "Канал не найден на сервере семьи." };
  const roles = [...new Set(input.roles)];
  if (roles.length > 25) return { ok: false, message: "Не больше 25 ролей." };
  for (const id of roles)
    if (!ctx.roles.has(id)) return { ok: false, message: "Роль не найдена на сервере семьи." };
  const top = name.split(" ")[0]!;
  if (roles.length && LOCKED_COMMANDS.has(top))
    return { ok: false, message: `Доступ к /${name} по ролям не настраивается.` };

  const rules = obj(await getSetting(db, Setting.COMMAND_RULES));
  const value = ruleValue(res.value);
  if (value) rules[name] = value;
  else delete rules[name];
  const access = obj(await getSetting(db, Setting.COMMAND_ACCESS));
  if (roles.length) access[name] = roles.map((id) => BigInt(id));
  else delete access[name];

  const v = res.value;
  const parts = [
    v.enabled ? "включена" : "выключена",
    v.channels.length ? `каналы: ${v.channels.map((c) => `<#${c}>`).join(", ")}` : "любые каналы",
    v.cooldown_sec ? `задержка ${v.cooldown_sec} сек.` : "без задержки",
    roles.length ? `роли: ${roles.map((r) => `<@&${r}>`).join(", ")}` : "обычные права",
    v.reply ? "свой ответ" : null,
  ].filter(Boolean);
  await saveFamilySettings(
    db,
    viewer.discordId,
    [
      { key: Setting.COMMAND_RULES, value: Object.keys(rules).length ? rules : null },
      { key: Setting.COMMAND_ACCESS, value: Object.keys(access).length ? access : null },
    ],
    { changes: [`Команда /${name}: ${parts.join(", ")}`], effects: [] },
  );
  revalidatePath("/famq/bot/commands");
  return { ok: true, message: "Сохранено. Бот применяет правило сразу." };
}
