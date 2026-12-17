"use server";

import { MessageJsonError, parseMessages, Setting, toPlain } from "@shelby/core";
import { canOpen } from "@shelby/core/site";
import { saveFamilySettings } from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getViewer } from "./viewer";

export interface RulesPreviewEmbed {
  title?: string;
  description?: string;
  color?: number;
  fields?: { name: string; value: string }[];
  footer?: string;
}
export interface RulesPreviewMessage {
  content: string;
  embeds: RulesPreviewEmbed[];
}
export type RulesResult =
  { ok: true; message: string; preview: RulesPreviewMessage[] } | { ok: false; message: string };

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Сообщения правил — в простой вид для примера на сайте. */
function previewOf(messages: unknown[]): RulesPreviewMessage[] {
  return (toPlain(messages) as Record<string, unknown>[]).map((m) => ({
    content: str(m.content) ?? "",
    embeds: ((m.embeds as Record<string, unknown>[]) ?? []).map((e) => ({
      title: str(e.title),
      description: str(e.description),
      color: typeof e.color === "number" ? e.color : undefined,
      fields: Array.isArray(e.fields)
        ? (e.fields as Record<string, unknown>[]).map((f) => ({
            name: str(f.name) ?? "",
            value: str(f.value) ?? "",
          }))
        : undefined,
      footer:
        e.footer && typeof e.footer === "object"
          ? str((e.footer as Record<string, unknown>).text)
          : undefined,
    })),
  }));
}

/** Проверить JSON правил (формат Discohook, как у /настройки → «Правила») и, если `save`, сохранить. */
export async function checkRules(text: string, save: boolean): Promise<RulesResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Это могут только администраторы панели бота." };
  let messages;
  try {
    messages = parseMessages(text);
  } catch (error) {
    if (error instanceof MessageJsonError) return { ok: false, message: error.message };
    throw error;
  }
  const preview = previewOf(messages);
  if (!save) return { ok: true, message: "JSON в порядке. Ниже — как это будет выглядеть.", preview };
  const embeds = messages.reduce((n, m) => n + m.embeds.length, 0);
  await saveFamilySettings(getDb(), viewer.discordId, [{ key: Setting.RULES_MESSAGES, value: messages }], {
    changes: [],
    effects: [],
    logs: [
      {
        category: "settings",
        action: "rules_updated",
        message: `Правила обновлены: сообщений ${messages.length}, эмбедов ${embeds}`,
      },
    ],
  });
  revalidatePath("/famq/bot/members");
  return {
    ok: true,
    message: "Правила сохранены. Чтобы обновить их в канале — «Панели Discord».",
    preview,
  };
}

/** Вернуть стандартные правила: удалить JSON и старый текст. */
export async function resetRules(): Promise<RulesResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Это могут только администраторы панели бота." };
  await saveFamilySettings(
    getDb(),
    viewer.discordId,
    [
      { key: Setting.RULES_MESSAGES, value: null },
      { key: Setting.RULES_TEXT, value: null },
    ],
    {
      changes: [],
      effects: [],
      logs: [{ category: "settings", action: "rules_reset", message: "Правила сброшены к стандартным" }],
    },
  );
  revalidatePath("/famq/bot/members");
  return { ok: true, message: "Правила сброшены к стандартным.", preview: [] };
}
