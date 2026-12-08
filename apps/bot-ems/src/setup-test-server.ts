/**
 * Разовая настройка ТЕСТОВОГО сервера EMS: создаёт роли и каналы, которые читает сайт, если их ещё нет
 * (сверка по имени, повторный запуск ничего не дублирует). Ничего не удаляет и не переименовывает.
 *
 *   pnpm --filter bot-ems setup-test:dev            # только показать, что будет создано
 *   pnpm --filter bot-ems setup-test:dev --apply    # создать
 *
 * Берёт BOT_TOKEN и SERVER_ID из apps/bot-ems/.env. Боту нужны «Управлять ролями» и «Управлять
 * каналами», а его роль — выше создаваемых. На сервере больше MAX_MEMBERS участников не запускается:
 * защита от боевого сервера, где роли и каналы ведут люди.
 */
import {
  type APIChannel,
  type APIGuild,
  type APIRole,
  type APIUser,
  ChannelType,
  OverwriteType,
  PermissionFlagsBits,
  REST,
  Routes,
} from "discord.js";
import { TEST_MAX_MEMBERS as MAX_MEMBERS, TEST_ROLE, TEST_ROLES as ROLES } from "./test-roles";

/**
 * Категории и каналы. `for` — что сайт туда пишет (для отчёта: какой канал выбрать где); `private` — канал
 * видит только руководство (в копии заявки — её ответы).
 */
const CATEGORIES: {
  name: string;
  channels: {
    name: string;
    type: ChannelType.GuildText | ChannelType.GuildVoice;
    for: string;
    private?: boolean;
  }[];
}[] = [
  {
    name: "Отчётность EMS",
    channels: [
      { name: "отчёты-pm", type: ChannelType.GuildText, for: "формы pm-promotion, pm-weekly" },
      { name: "отчёты-in", type: ChannelType.GuildText, for: "форма in-promotion" },
      { name: "отчёты-di", type: ChannelType.GuildText, for: "формы di-promotion, di-weekly" },
      { name: "отчёты-psid", type: ChannelType.GuildText, for: "формы psid-promotion, psid-weekly" },
      { name: "отчёты-had", type: ChannelType.GuildText, for: "формы had-promotion, had-weekly" },
      {
        name: "отчёты-high-staff",
        type: ChannelType.GuildText,
        for: "формы high-staff-promotion, high-staff-weekly",
      },
    ],
  },
  {
    name: "Кадры",
    channels: [
      { name: "запрос-на-перевод", type: ChannelType.GuildText, for: "форма transfer" },
      { name: "запись-на-переаттестацию", type: ChannelType.GuildText, for: "форма recert" },
      { name: "кадровые-запросы", type: ChannelType.GuildText, for: "форма transfer-out" },
      {
        name: "заявления-на-должность",
        type: ChannelType.GuildText,
        for: "форма position",
        private: true,
      },
      { name: "запросы-на-блат", type: ChannelType.GuildText, for: "форма blat", private: true },
      { name: "помощь-старшего-состава", type: ChannelType.GuildText, for: "форма hs-help", private: true },
      { name: "вынесение-из-чс", type: ChannelType.GuildText, for: "форма blacklist-removal", private: true },
    ],
  },
  {
    name: "PSID",
    channels: [
      { name: "график-проверок", type: ChannelType.GuildText, for: "график PSID (/admin/norms?scope=psid)" },
      {
        name: "терапевт",
        type: ChannelType.GuildText,
        for: "формы therapist-application, therapist-report",
      },
    ],
  },
  {
    name: "Экзамены",
    channels: [
      { name: "Экзамен #1", type: ChannelType.GuildVoice, for: "экзамены и лекции" },
      { name: "Экзамен #2", type: ChannelType.GuildVoice, for: "экзамены и лекции" },
      { name: "Переаттестация", type: ChannelType.GuildVoice, for: "переаттестация" },
    ],
  },
  {
    name: "Общение",
    channels: [
      { name: "общение", type: ChannelType.GuildText, for: "люди" },
      { name: "Voice #1", type: ChannelType.GuildVoice, for: "люди" },
    ],
  },
];

async function main() {
  const apply = process.argv.includes("--apply");
  const token = process.env.BOT_TOKEN?.trim();
  const guildId = process.env.SERVER_ID?.trim();
  if (!token || !guildId) throw new Error("Нужны BOT_TOKEN и SERVER_ID (apps/bot-ems/.env)");
  const rest = new REST({ version: "10" }).setToken(token);

  const guild = (await rest.get(Routes.guild(guildId), {
    query: new URLSearchParams({ with_counts: "true" }),
  })) as APIGuild & { approximate_member_count?: number };
  const members = guild.approximate_member_count ?? 0;
  console.log(`Сервер: ${guild.name} (${guildId}), участников: ${members}`);
  if (members > MAX_MEMBERS)
    throw new Error(`Участников больше ${MAX_MEMBERS} — похоже на боевой сервер, не трогаю.`);

  const roles = (await rest.get(Routes.guildRoles(guildId))) as APIRole[];
  const roleByName = new Map(roles.map((r) => [r.name, r]));
  // Новая роль встаёт внизу, над @everyone: создаём снизу вверх, чтобы порядок был как в списке.
  for (const r of [...ROLES].reverse()) {
    const have = roleByName.get(r.name);
    if (have) {
      console.log(`  роль есть      ${r.name} → ${r.site}`);
      continue;
    }
    if (!apply) {
      console.log(`  роль создать   ${r.name} → ${r.site}`);
      continue;
    }
    const made = (await rest.post(Routes.guildRoles(guildId), {
      body: { name: r.name, color: r.color, permissions: "0", hoist: false, mentionable: true },
      reason: "Тестовый сервер EMS: роли сайта",
    })) as APIRole;
    roleByName.set(made.name, made);
    console.log(`  роль создана   ${r.name} (${made.id}) → ${r.site}`);
  }

  // Закрытый канал: @everyone не видит, руководство видит, бот — видит и пишет.
  const closed = async () => {
    const me = (await rest.get(Routes.user())) as APIUser;
    const view = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.ReadMessageHistory;
    const write = PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks;
    const leaders = [TEST_ROLE.chief, TEST_ROLE.deputy, TEST_ROLE.acd].map((name) => {
      const role = roleByName.get(name);
      if (!role) throw new Error(`Нет роли ${name}: закрытый канал не создать`);
      return { id: role.id, type: OverwriteType.Role, allow: String(view), deny: "0" };
    });
    return [
      { id: guildId, type: OverwriteType.Role, allow: "0", deny: String(PermissionFlagsBits.ViewChannel) },
      { id: me.id, type: OverwriteType.Member, allow: String(view | write), deny: "0" },
      ...leaders,
    ];
  };

  const channels = (await rest.get(Routes.guildChannels(guildId))) as (APIChannel & {
    parent_id?: string | null;
  })[];
  for (const cat of CATEGORIES) {
    let parent = channels.find((c) => c.type === ChannelType.GuildCategory && c.name === cat.name);
    if (!parent && apply) {
      parent = (await rest.post(Routes.guildChannels(guildId), {
        body: { name: cat.name, type: ChannelType.GuildCategory },
        reason: "Тестовый сервер EMS: каналы сайта",
      })) as APIChannel;
      channels.push(parent);
    }
    console.log(`${parent ? "" : "[создать] "}${cat.name}`);
    for (const ch of cat.channels) {
      const have = parent && channels.find((c) => c.parent_id === parent.id && c.name === ch.name);
      if (have) {
        console.log(`  есть      ${ch.name} (${have.id}) — ${ch.for}`);
        continue;
      }
      if (!apply || !parent) {
        console.log(`  создать   ${ch.name} — ${ch.for}`);
        continue;
      }
      const made = (await rest.post(Routes.guildChannels(guildId), {
        body: {
          name: ch.name,
          type: ch.type,
          parent_id: parent.id,
          ...(ch.private ? { permission_overwrites: await closed() } : {}),
        },
        reason: "Тестовый сервер EMS: каналы сайта",
      })) as APIChannel;
      channels.push(made);
      console.log(`  создан    ${ch.name} (${made.id}) — ${ch.for}`);
    }
  }
  if (!apply) console.log("\nЭто проверка. Создать: добавь --apply.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
