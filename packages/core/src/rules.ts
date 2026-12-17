/** Правила семьи: стандартный текст и JSON для правки (utils/rules.py). Общие для бота и сайта. */
import { BOT_NAME } from "./config";
import { exportMessages, type StoredMessage } from "./message-json";

export const DEFAULT_RULES = `Правила семьи ${BOT_NAME}

1. Уважайте участников семьи и сервера.
2. Не нарушайте правила Majestic RP.
3. Соблюдайте РП-логичность и адекватность.
4. Не разглашайте личные данные участников.
5. Выполняйте поручения руководящего состава.
6. Не используйте баги и читы.
7. Не занимайтесь деаном, токсичностью и провокациями.
8. Вопросы по семье решаются через руководство или рекрутов.
`;

export const RULES_TITLE = `Правила семьи ${BOT_NAME}`;

/** Текущие правила в JSON Discohook: из `rules_messages`, иначе шаблон из старого `rules_text` или стандартный. */
export function rulesJson(messages: unknown, text: unknown): string {
  if (Array.isArray(messages) && messages.length > 0) return exportMessages(messages as StoredMessage[]);
  const body = Array.from(String(text || DEFAULT_RULES))
    .slice(0, 4000)
    .join("");
  return exportMessages([{ content: "", embeds: [{ title: RULES_TITLE, description: body }] }]);
}
