/**
 * Тестовая панель (только тестовый сервер EMS, TEST_TOOLS=1): человек сам выдаёт себе роли, ранг сайта и
 * ник, чтобы смотреть сайт глазами разных сотрудников. Готовые образы ставят набор целиком; меню отдела,
 * должностей и ранга меняют по одной части. Трогает только тестовые роли (`test-roles.ts`), остальные роли
 * человека не меняет. На сервере больше TEST_MAX_MEMBERS участников не работает: защита от боевого.
 */
import type { ConsoleLog } from "@shelby/core";
import {
  EMS_DEPARTMENTS,
  EMS_RANK,
  type EmsDepartment,
  emsDisplayName,
  parseEmsNick,
} from "@shelby/core/site";
import { type Db, getEmsRank, setEmsRankForTest } from "@shelby/db";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Interaction,
  type MessageCreateOptions,
  MessageFlags,
  PermissionFlagsBits,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  StringSelectMenuBuilder,
} from "discord.js";
import { TEST_DEPARTMENT_ROLE, TEST_MAX_MEMBERS, TEST_ROLE } from "./test-roles";

export const TEST_PANEL_COMMAND = "тест-панель";
const PREFIX = "emstest:";

/** Должности, руководство и квалификация: меню «Должности» заменяет их набор целиком. */
export const TEST_POSITION_ROLES: { role: string; label: string }[] = [
  { role: TEST_ROLE.highStaff, label: "High Staff" },
  { role: TEST_ROLE.instructor, label: "Инструктор" },
  { role: TEST_ROLE.depHead, label: "Dep.Head" },
  { role: TEST_ROLE.head, label: "Head" },
  { role: TEST_ROLE.curator, label: "Куратор" },
  { role: TEST_ROLE.therapist, label: "Терапевт" },
  { role: TEST_ROLE.acd, label: "ACD — Assistant Chief Doctor" },
  { role: TEST_ROLE.deputy, label: "DCD — Deputy Chief Doctor" },
  { role: TEST_ROLE.chief, label: "CD — Chief" },
];

const DEPARTMENT_ROLES = new Set(Object.values(TEST_DEPARTMENT_ROLE));
const POSITION_ROLES = new Set(TEST_POSITION_ROLES.map((p) => p.role));
/** Все роли, которыми управляет панель. */
export const TEST_MANAGED_ROLES: ReadonlySet<string> = new Set([
  TEST_ROLE.staff,
  ...DEPARTMENT_ROLES,
  ...POSITION_ROLES,
]);

export interface TestPreset {
  key: string;
  label: string;
  department: EmsDepartment | null;
  positions: string[];
  rank: number;
}

/** Готовые образы: кого чаще всего надо проверить. */
export const TEST_PRESETS: TestPreset[] = [
  { key: "in2", label: "Стажёр IN · 2", department: "IN", positions: [], rank: 2 },
  { key: "pm5", label: "PM · 5", department: "PM", positions: [], rank: 5 },
  { key: "had6", label: "Средний HAD · 6", department: "HAD", positions: [], rank: 6 },
  { key: "psid7", label: "Терапевт PSID · 7", department: "PSID", positions: [TEST_ROLE.therapist], rank: 7 },
  { key: "di8", label: "Инструктор DI · 8", department: "DI", positions: [TEST_ROLE.instructor], rank: 8 },
  {
    key: "had10",
    label: "HighStaff HAD · 10",
    department: "HAD",
    positions: [TEST_ROLE.highStaff],
    rank: 10,
  },
  {
    key: "psid12",
    label: "Head PSID · 12",
    department: "PSID",
    positions: [TEST_ROLE.highStaff, TEST_ROLE.head],
    rank: 12,
  },
  {
    key: "pm13",
    label: "Куратор PM · 13",
    department: "PM",
    positions: [TEST_ROLE.highStaff, TEST_ROLE.curator],
    rank: 13,
  },
  { key: "cd", label: "Chief Doctor · 16", department: null, positions: [TEST_ROLE.chief], rank: 16 },
];

/** Что хочет человек: образ, сброс или одна часть набора. */
export type TestChange =
  | { kind: "preset"; preset: TestPreset }
  | { kind: "reset" }
  | { kind: "department"; department: EmsDepartment | null }
  | { kind: "positions"; roles: string[] }
  | { kind: "rank"; rank: number | null };

export interface TestState {
  /** Названия ролей человека (все, не только тестовые). */
  roles: ReadonlySet<string>;
  rank: number | null;
}

/** Новый набор тестовых ролей и ранг. Роли не из панели не трогаются. */
export function applyTestChange(state: TestState, change: TestChange): TestState {
  const roles = new Set(state.roles);
  const clear = (names: ReadonlySet<string>) => names.forEach((n) => roles.delete(n));
  switch (change.kind) {
    case "reset":
      clear(TEST_MANAGED_ROLES);
      return { roles, rank: null };
    case "preset": {
      clear(TEST_MANAGED_ROLES);
      roles.add(TEST_ROLE.staff);
      if (change.preset.department) roles.add(TEST_DEPARTMENT_ROLE[change.preset.department]);
      change.preset.positions.forEach((r) => roles.add(r));
      return { roles, rank: change.preset.rank };
    }
    case "department":
      clear(DEPARTMENT_ROLES);
      roles.add(TEST_ROLE.staff);
      if (change.department) roles.add(TEST_DEPARTMENT_ROLE[change.department]);
      return { roles, rank: state.rank };
    case "positions":
      clear(POSITION_ROLES);
      roles.add(TEST_ROLE.staff);
      change.roles.filter((r) => POSITION_ROLES.has(r)).forEach((r) => roles.add(r));
      return { roles, rank: state.rank };
    case "rank":
      return { roles, rank: change.rank };
  }
}

/** Префикс ника: руководство — его сокращение, иначе отдел; не сотрудник — без префикса. */
export function testNickPrefix(roles: ReadonlySet<string>): string | null {
  if (!roles.has(TEST_ROLE.staff)) return null;
  if (roles.has(TEST_ROLE.chief)) return "CD";
  if (roles.has(TEST_ROLE.deputy)) return "DCD";
  if (roles.has(TEST_ROLE.acd)) return "ACD";
  return EMS_DEPARTMENTS.find((d) => roles.has(TEST_DEPARTMENT_ROLE[d])) ?? null;
}

/**
 * Ник по формату сайта `ОТДЕЛ | Имя Фамилия | Static`: имя и Static берём из текущего ника, иначе — имя
 * Discord (одно слово — с фамилией «Тест») и последние 5 цифр ID. Без префикса ник не меняем (null).
 */
export function testNick(
  roles: ReadonlySet<string>,
  current: string | null,
  displayName: string,
  userId: string,
): string | null {
  const prefix = testNickPrefix(roles);
  if (!prefix) return null;
  const parsed = parseEmsNick(current);
  const own = parsed.issues.includes("no-surname") ? null : emsDisplayName(parsed);
  const words = displayName.replace(/[|]/g, " ").split(/\s+/).filter(Boolean);
  const name = own ?? (words.length > 1 ? words.slice(0, 2).join(" ") : `${words[0] ?? "Сотрудник"} Тест`);
  const staticId = parsed.staticId ?? userId.slice(-5);
  const head = `${prefix} | `;
  const tail = ` | ${staticId}`;
  return `${head}${name.slice(0, 32 - head.length - tail.length)}${tail}`;
}

/** Разбор custom_id и значений меню панели в изменение; чужой компонент — null. */
export function parseTestComponent(customId: string, values: readonly string[] = []): TestChange | null {
  if (!customId.startsWith(PREFIX)) return null;
  const [what, arg] = customId.slice(PREFIX.length).split(":");
  if (what === "reset") return { kind: "reset" };
  if (what === "preset") {
    const preset = TEST_PRESETS.find((p) => p.key === arg);
    return preset ? { kind: "preset", preset } : null;
  }
  if (what === "dept") {
    const v = values[0];
    return { kind: "department", department: EMS_DEPARTMENTS.find((d) => d === v) ?? null };
  }
  if (what === "pos") return { kind: "positions", roles: [...values] };
  if (what === "rank") {
    const n = Number(values[0]);
    return { kind: "rank", rank: Number.isInteger(n) && n >= EMS_RANK.min && n <= EMS_RANK.max ? n : null };
  }
  return null;
}

/** Сообщение панели: пояснение, образы (2 ряда), меню отдела, должностей и ранга. */
export function testPanelMessage(): MessageCreateOptions {
  const buttons = [
    ...TEST_PRESETS.map((p) =>
      new ButtonBuilder()
        .setCustomId(`${PREFIX}preset:${p.key}`)
        .setLabel(p.label)
        .setStyle(ButtonStyle.Secondary),
    ),
    new ButtonBuilder()
      .setCustomId(`${PREFIX}reset`)
      .setLabel("Сбросить (гость)")
      .setStyle(ButtonStyle.Danger),
  ];
  const dept = new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}dept`)
    .setPlaceholder("Отдел")
    .addOptions(...EMS_DEPARTMENTS.map((d) => ({ label: d, value: d })), {
      label: "Без отдела",
      value: "none",
    });
  const pos = new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}pos`)
    .setPlaceholder("Должности, руководство, «Терапевт» — набор целиком")
    .setMinValues(0)
    .setMaxValues(TEST_POSITION_ROLES.length)
    .addOptions(TEST_POSITION_ROLES.map((p) => ({ label: p.label, value: p.role })));
  const rank = new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX}rank`)
    .setPlaceholder("Ранг на сайте")
    .addOptions(
      ...Array.from({ length: EMS_RANK.max }, (_, i) => ({ label: `${i + 1} ранг`, value: String(i + 1) })),
      { label: "Без ранга", value: "none" },
    );
  return {
    embeds: [
      {
        title: "Тестовая панель",
        description: [
          "Выдайте себе роли, чтобы посмотреть сайт глазами другого сотрудника. Образ ставит набор целиком; меню меняют одну часть.",
          "Вместе с ролями бот ставит ранг на сайте и ник по формату `ОТДЕЛ | Имя Фамилия | Static`. После выбора обновите страницу сайта.",
          "Только для тестового сервера: на боевом панели нет.",
        ].join("\n\n"),
        color: 0x95a5a6,
      },
    ],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(0, 5)),
      new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(5, 10)),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(dept),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(pos),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(rank),
    ],
    allowedMentions: { parse: [] },
  };
}

export const testPanelCommand: RESTPostAPIChatInputApplicationCommandsJSONBody = {
  name: TEST_PANEL_COMMAND,
  description: "Опубликовать тестовую панель ролей в этот канал (только тестовый сервер)",
  default_member_permissions: String(PermissionFlagsBits.Administrator),
  contexts: [0],
};

/** Обработка команды и нажатий панели. Работает только на своём сервере и только если он маленький. */
export function createTestPanel(db: Db, opts: { serverId: string; siteUrl: string | null }, log: ConsoleLog) {
  const allowed = (guild: Guild | null): guild is Guild =>
    !!guild && guild.id === opts.serverId && guild.memberCount <= TEST_MAX_MEMBERS;

  async function publish(i: ChatInputCommandInteraction) {
    if (!allowed(i.guild) || !i.channel?.isSendable()) {
      await i.reply({
        content: "Тестовая панель — только на тестовом сервере EMS.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await i.channel.send(testPanelMessage());
    await i.reply({ content: "Панель опубликована.", flags: MessageFlags.Ephemeral });
  }

  async function apply(member: GuildMember, change: TestChange): Promise<string> {
    const guild = member.guild;
    const current = await getEmsRank(db, member.id);
    const before: TestState = { roles: new Set(member.roles.cache.map((r) => r.name)), rank: current };
    const after = applyTestChange(before, change);
    const byName = new Map(guild.roles.cache.map((r) => [r.name, r]));
    const missing = [...after.roles].filter((n) => TEST_MANAGED_ROLES.has(n) && !byName.has(n));
    const add = [...after.roles].filter((n) => !before.roles.has(n) && byName.has(n));
    const remove = [...before.roles].filter((n) => TEST_MANAGED_ROLES.has(n) && !after.roles.has(n));
    const notes: string[] = [];
    if (missing.length) notes.push(`Нет ролей на сервере: ${missing.join(", ")} (setup-test:dev --apply).`);
    try {
      // Выдаём от участника, которого вернул remove: кэш `member` после remove не обновляется.
      const current = remove.length
        ? await member.roles.remove(
            remove.map((n) => byName.get(n)!.id),
            "Тестовая панель",
          )
        : member;
      if (add.length)
        await current.roles.add(
          add.map((n) => byName.get(n)!.id),
          "Тестовая панель",
        );
    } catch (error) {
      log.warn(`Тестовая панель: роли ${member.user.tag} не изменены`, error);
      return "Роли не изменены: роль бота должна быть выше тестовых ролей и с правом «Управлять ролями».";
    }
    if (after.rank !== before.rank) await setEmsRankForTest(db, member.id, after.rank);
    const nick = testNick(
      after.roles,
      member.nickname,
      member.user.globalName ?? member.user.username,
      member.id,
    );
    if (nick && nick !== member.nickname) {
      try {
        await member.setNickname(nick, "Тестовая панель");
      } catch {
        notes.push(`Ник не изменить (владельцу сервера бот ник не меняет) — поставьте сами: \`${nick}\``);
      }
    }
    const mine = [...after.roles].filter((n) => TEST_MANAGED_ROLES.has(n));
    return [
      `Роли: ${mine.length ? mine.join(", ") : "нет — вы гость"}.`,
      `Ранг на сайте: ${after.rank ?? "нет"}.${nick ? ` Ник: \`${nick}\`.` : ""}`,
      ...notes,
      "Обновите страницу сайта.",
    ].join("\n");
  }

  return {
    command: testPanelCommand,
    /** Зарегистрировать команду на тестовом сервере (на большом — не регистрирует). */
    async register(guild: Guild) {
      if (guild.memberCount > TEST_MAX_MEMBERS) {
        log.warn(`TEST_TOOLS: на сервере ${guild.memberCount} участников — тестовая панель выключена`);
        return;
      }
      await guild.commands.create(testPanelCommand);
      log.info(`Тестовая панель: команда /${TEST_PANEL_COMMAND} на сервере ${guild.name}`);
    },
    async handle(i: Interaction) {
      if (i.isChatInputCommand() && i.commandName === TEST_PANEL_COMMAND) return publish(i);
      if (!i.isButton() && !i.isStringSelectMenu()) return;
      const change = parseTestComponent(i.customId, i.isStringSelectMenu() ? i.values : []);
      if (!change) return;
      if (!allowed(i.guild)) {
        await i.reply({
          content: "Тестовая панель — только на тестовом сервере EMS.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const member = await i.guild.members.fetch(i.user.id);
      const text = await apply(member, change);
      const link = opts.siteUrl
        ? [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setStyle(ButtonStyle.Link)
                .setLabel("Открыть сайт")
                .setURL(`${opts.siteUrl}/ems/home`),
            ),
          ]
        : [];
      await i.editReply({ content: text, components: link });
    },
  };
}
