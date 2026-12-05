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
import { type APIChannel, type APIGuild, type APIRole, ChannelType, REST, Routes } from "discord.js";

const MAX_MEMBERS = 30;

/** Роли сверху вниз. `site` — какая роль сайта ей сопоставляется в /admin/roles (для отчёта). */
const ROLES: { name: string; color: number; site: string }[] = [
  { name: "Chief", color: 0x8e44ad, site: "Chief Doctor (CD)" },
  { name: "Vice Chief Doctor", color: 0x7b2fbe, site: "Deputy Chief Doctor (DCD) — уточнить" },
  { name: "Deputy Chief", color: 0xe84393, site: "уточнить: DCD или не руководство" },
  { name: "Assistant Chief Doctor", color: 0xd291bc, site: "Assistant Chief Doctor (ACD)" },
  { name: "Curator of Department", color: 0x16a085, site: "Куратор (без отдела)" },
  { name: "Head of Department", color: 0x2e7d5b, site: "Head (без отдела)" },
  { name: "Dep.Head of Department", color: 0x1abc9c, site: "Dep Head (без отдела)" },
  { name: "High Staff", color: 0x95a5a6, site: "HighStaff" },
  { name: "Instructor of Department", color: 0x7f8c8d, site: "Инструктор (без отдела)" },
  { name: "HAD | Hospital Administration Department", color: 0x34495e, site: "Отдел HAD" },
  { name: "DI | Department of Internship", color: 0xe07b5f, site: "Отдел DI" },
  {
    name: "PSID | Psychological and Sanitary-Epidemiological Department",
    color: 0x8e5bd6,
    site: "Отдел PSID",
  },
  { name: "PM | Paramedic", color: 0x2471a3, site: "Отдел PM" },
  { name: "IN | Internship", color: 0x2ecc71, site: "Отдел IN" },
  { name: "Терапевт", color: 0x5dade2, site: "Терапевт" },
  { name: "Staff EMS", color: 0xe74c3c, site: "Сотрудник EMS" },
];

/** Категории и каналы. `for` — что сайт туда пишет (для отчёта: какой канал выбрать где). */
const CATEGORIES: {
  name: string;
  channels: { name: string; type: ChannelType.GuildText | ChannelType.GuildVoice; for: string }[];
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
      { name: "запрос-на-перевод", type: ChannelType.GuildText, for: "формы transfer, transfer-out" },
      { name: "запись-на-переаттестацию", type: ChannelType.GuildText, for: "форма recert" },
      { name: "кадровые-запросы", type: ChannelType.GuildText, for: "формы blat, hs-help" },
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
        body: { name: ch.name, type: ch.type, parent_id: parent.id },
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
