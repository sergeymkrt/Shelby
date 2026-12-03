/**
 * Модуль tasks: задачи (cogs/tasks.py).
 *
 * Панель «Отправить задачу» → форма (название, описание, приоритет) → выбор исполнителя (одна или несколько
 * ролей либо человек из разрешённых списков) → публикация в форуме задач с тегом P1/P2/P3.
 *
 * В публикации кнопка «Взять в работу»: взять может только исполнитель (человек или обладатель любой из ролей)
 * и только один — это гарантирует условный UPDATE в БД. После этого появляется «Завершить», которую нажать
 * может только взявший. Выполненная задача получает тег «Выполнено», ветка закрывается. Ставят задачи
 * руководство и старший состав (/настройки → «Руководство и рекрутёры»). Пока задача не
 * выполнена, руководство может удалить её кнопкой «Удалить» (с подтверждением); любую задачу — командой
 * /задача-удалить. Если публикацию удалили руками, запись удаляется вслед за ней.
 *
 * Кнопки обрабатываются слушателями по custom_id `task:<действие>:<id>`, поэтому работают после перезапуска.
 */
import {
  mskIsoformat,
  mskStrftime,
  parseDigits,
  pyStrip,
  sanitizeSingleLine,
  Setting,
  sliceChars,
} from "@shelby/core";
import {
  addTask,
  completeTask,
  deleteTask,
  getIdsSetting,
  getTask,
  getTaskByThread,
  setTaskMessage,
  takeTask,
  taskStats,
  toId,
  type TaskRow,
} from "@shelby/db";
import {
  discordErrorText,
  ensureForumTags,
  findForumTags,
  ForumTagLimitError,
  getGuildMember,
  infoEmbed,
  isForbidden,
  canCreateTasks,
  isManagement,
  requires,
  resolveChannel,
  warningEmbed,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  Events,
  ForumChannel,
  MessageFlags,
  StringSelectMenuBuilder,
  ThreadChannel,
  type ChatInputCommandInteraction,
  type GatewayDispatchPayload,
  type Guild,
  type GuildMember,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
  type Role,
  type User,
} from "discord.js";
import { opt } from "../framework/commands";
import { buildModal } from "../framework/modals";
import { reply, type RepliableInteraction } from "../framework/reply";
import { on, type BotContext, type Module } from "../framework/types";
import { attachView } from "../framework/views";
import {
  assigneeMention,
  NEW_ID,
  PREFIX,
  PRIORITIES,
  TAG_DONE,
  TAG_IN_PROGRESS,
  TAGS,
  taskComponents,
  taskEmbed,
  taskRoleIds,
  taskTitle,
  userMention,
} from "../shared/tasks";

const STATS_DAYS = 30;
const PICKER_TIMEOUT = 600;
const FORM_ID = `${PREFIX}form`;
const NO_RIGHTS = "Ставить задачи могут только руководство и старший состав.";
const NO_ASSIGNEES = "Нет разрешённых исполнителей: добавь роли или людей в /настройки → «Задачи».";

function canTake(member: GuildMember | null, row: TaskRow): boolean {
  if (member === null) return false;
  if (row.assigneeUserId) return member.id === row.assigneeUserId;
  const roleIds = taskRoleIds(row);
  if (roleIds.length > 0) return member.roles.cache.some((role) => roleIds.includes(role.id));
  return true;
}

async function forum(ctx: BotContext): Promise<ForumChannel | null> {
  const channel = await resolveChannel(ctx.client, toId(await ctx.settings.getSetting(Setting.TASKS_FORUM)));
  return channel instanceof ForumChannel ? channel : null;
}

const isTagProblem = (error: unknown) =>
  error instanceof DiscordAPIError || error instanceof ForumTagLimitError;

/** Ошибка обработки кнопки или формы задач (_guard): лог и короткий ответ. */
async function guard(ctx: BotContext, interaction: RepliableInteraction, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const customId = "customId" in interaction ? interaction.customId : "";
    await ctx.logger.logException("view_error", error, {
      user: interaction.user,
      message: `Задачи: ${customId}`,
    });
    const text = "Ошибка при обработке. Подробности в логе ошибок.";
    try {
      if (interaction.replied || interaction.deferred)
        await interaction.followUp({ content: text, flags: MessageFlags.Ephemeral });
      else await interaction.reply({ content: text, flags: MessageFlags.Ephemeral });
    } catch (err) {
      if (!(err instanceof DiscordAPIError)) throw err;
    }
  }
}

// ---------- создание ----------

const byId = (a: string, b: string) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);

async function assigneeOptions(ctx: BotContext, guild: Guild): Promise<[Role[], [string, string][]]> {
  const roles = [...(await getIdsSetting(ctx.settings, Setting.TASK_ASSIGNEE_ROLES))]
    .sort(byId)
    .map((id) => guild.roles.cache.get(id))
    .filter((r): r is Role => r !== undefined);
  const users: [string, string][] = [];
  for (const userId of [...(await getIdsSetting(ctx.settings, Setting.TASK_ASSIGNEE_USERS))].sort(byId)) {
    const member = guild.members.cache.get(userId);
    users.push([userId, member ? member.displayName : `ID ${userId}`]);
  }
  return [roles.slice(0, 25), users.slice(0, 25)];
}

const isManager = async (ctx: BotContext, interaction: RepliableInteraction) =>
  isManagement(await getGuildMember(interaction, ctx.config.serverId), ctx.env);

/** Ставить задачи: руководство и старший состав. */
const mayCreate = async (ctx: BotContext, interaction: RepliableInteraction) =>
  canCreateTasks(await getGuildMember(interaction, ctx.config.serverId), ctx.env);

async function openForm(ctx: BotContext, interaction: MessageComponentInteraction) {
  if (!(await mayCreate(ctx, interaction))) return reply(interaction, NO_RIGHTS);
  if ((await forum(ctx)) === null)
    return reply(interaction, "Форум задач не настроен: /настройки → «Задачи».");
  const [roles, users] = await assigneeOptions(ctx, interaction.guild!);
  if (roles.length === 0 && users.length === 0) return reply(interaction, NO_ASSIGNEES);
  await interaction.showModal(
    buildModal(FORM_ID, "Новая задача", [
      { customId: "title", label: "Название", maxLength: 90 },
      {
        customId: "description",
        label: "Описание",
        paragraph: true,
        maxLength: 3000,
        placeholder: "Что сделать, где, к какому сроку",
      },
      {
        customId: "priority",
        label: "Приоритет: 1, 2 или 3",
        minLength: 1,
        maxLength: 1,
        placeholder: "1 — срочно, 2 — обычный, 3 — низкий",
      },
    ]),
  );
}

interface Draft {
  title: string;
  description: string | null;
  priority: number;
}

const field = (interaction: ModalSubmitInteraction, id: string) => {
  try {
    return interaction.fields.getTextInputValue(id);
  } catch {
    return ""; // text_values.get(id, "")
  }
};

async function submitForm(ctx: BotContext, interaction: ModalSubmitInteraction) {
  if (!(await mayCreate(ctx, interaction))) return reply(interaction, NO_RIGHTS);
  const title = sanitizeSingleLine(field(interaction, "title"), 90);
  const description = sliceChars(pyStrip(field(interaction, "description")), 3000);
  const rawPriority = pyStrip(field(interaction, "priority"));
  if (!title) return reply(interaction, "Название не может быть пустым.");
  if (!["1", "2", "3"].includes(rawPriority)) {
    return reply(interaction, "Приоритет — цифра 1, 2 или 3. Нажми «Отправить задачу» ещё раз.");
  }
  const [roles, users] = await assigneeOptions(ctx, interaction.guild!);
  if (roles.length === 0 && users.length === 0) return reply(interaction, NO_ASSIGNEES);
  const draft: Draft = { title, description: description || null, priority: Number(rawPriority) };

  // AssigneePicker: эфемерный выбор исполнителя, черновик живёт в памяти, пока открыт выбор.
  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (roles.length > 0) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("taskpick:roles")
          .setPlaceholder("Роли-исполнители (можно несколько)")
          .setMinValues(1)
          .setMaxValues(roles.length)
          .addOptions(roles.map((r) => ({ label: sliceChars(`@${r.name}`, 100), value: r.id }))),
      ),
    );
  }
  if (users.length > 0) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("taskpick:user")
          .setPlaceholder("Человек-исполнитель")
          .addOptions(users.map(([uid, name]) => ({ label: sliceChars(name, 100), value: uid }))),
      ),
    );
  }
  const label = PRIORITIES[draft.priority]![0];
  await interaction.reply({
    content: `**[${label}] ${title}**\nКому задача? Выбери одну или несколько ролей либо человека.`,
    components,
    flags: MessageFlags.Ephemeral,
  });
  const message = await interaction.fetchReply();
  const authorId = interaction.user.id;
  const pick = async (i: MessageComponentInteraction, roleIds: string[], userId: string | null) => {
    if (i.user.id !== authorId) return; // interaction_check: чужие нажатия без ответа
    if (!(await mayCreate(ctx, i))) {
      await i.reply({ content: NO_RIGHTS, flags: MessageFlags.Ephemeral });
      return;
    }
    collector.stop();
    await i.update({ content: "⏳ Публикую задачу…", components: [] });
    await publish(ctx, i, draft, roleIds, userId);
  };
  const values = (i: MessageComponentInteraction) => (i as unknown as { values: string[] }).values;
  const collector = attachView(ctx, message, {
    owner: "AssigneePicker",
    timeoutSeconds: PICKER_TIMEOUT,
    errorReply: "Ошибка при создании задачи. Подробности в логе ошибок.",
    handlers: {
      "taskpick:roles": (i) => pick(i, values(i), null),
      "taskpick:user": (i) => pick(i, [], values(i)[0]!),
    },
  });
}

/** Создаёт задачу и публикацию в форуме. Ответ на выбор исполнителя уже отправлен (update). */
async function publish(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  draft: Draft,
  roleIds: string[],
  userId: string | null,
) {
  const target = await forum(ctx);
  if (target === null) {
    await interaction.editReply({ content: "❌ Форум задач не настроен: /настройки → «Задачи»." });
    return;
  }
  try {
    await ensureForumTags(target, TAGS);
  } catch (error) {
    if (!isTagProblem(error)) throw error; // без тегов публикация всё равно создаётся
  }
  const taskId = await addTask(ctx.db, {
    ...draft,
    authorId: interaction.user.id,
    assigneeRoleIds: roleIds,
    assigneeUserId: userId,
  });
  const row = (await getTask(ctx.db, taskId))!;
  const ping = userId ? `<@${userId}>` : roleIds.map((rid) => `<@&${rid}>`).join(" ");
  let thread: ThreadChannel;
  try {
    thread = await target.threads.create({
      name: sliceChars(taskTitle(row), 100),
      message: {
        content: ping,
        embeds: [taskEmbed(row)],
        components: taskComponents(row),
        allowedMentions: { users: userId ? [userId] : [], roles: roleIds },
      },
      appliedTags: findForumTags(target, PRIORITIES[row.priority]![0]),
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await deleteTask(ctx.db, taskId);
    await interaction.editReply({ content: `❌ Не удалось создать публикацию: ${discordErrorText(error)}` });
    return;
  }
  // Первое сообщение публикации форума имеет тот же ID, что и ветка.
  const messageId = thread.id;
  const jumpUrl = `https://discord.com/channels/${thread.guildId}/${thread.id}/${messageId}`;
  await setTaskMessage(ctx.db, taskId, thread.id, messageId);
  await ctx.logger.log("tasks", "task_created", {
    user: interaction.user,
    message: `#${taskId} «${taskTitle(row)}» → ${ping}`,
    jumpLink: jumpUrl,
  });
  await interaction.editReply({ content: `✅ Задача опубликована: ${jumpUrl}` });
}

// ---------- взять и завершить ----------

/** Тег приоритета + тег статуса; для выполненной задачи ветка ещё и закрывается. */
async function setTags(channel: unknown, row: TaskRow, statusTag: string, close = false): Promise<void> {
  if (!(channel instanceof ThreadChannel) || !(channel.parent instanceof ForumChannel)) return;
  const appliedTags = findForumTags(channel.parent, PRIORITIES[row.priority]![0], statusTag);
  try {
    await channel.edit(close ? { appliedTags, archived: true, locked: true } : { appliedTags });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    if (close) {
      // нет права «Управлять ветками»: хотя бы архивируем
      try {
        await channel.edit({ appliedTags, archived: true });
      } catch (err) {
        if (!(err instanceof DiscordAPIError)) throw err;
      }
    }
  }
}

async function take(ctx: BotContext, interaction: MessageComponentInteraction, taskId: number) {
  let row = await getTask(ctx.db, taskId);
  if (row === null) return reply(interaction, "Задача не найдена.");
  if (row.status !== "OPEN") return reply(interaction, `Задачу уже взял ${userMention(row.takenBy)}.`);
  if (!canTake(await getGuildMember(interaction, ctx.config.serverId), row)) {
    return reply(interaction, `Эта задача для ${assigneeMention(row)}: взять её может только исполнитель.`);
  }
  if (!(await takeTask(ctx.db, taskId, interaction.user.id))) {
    row = await getTask(ctx.db, taskId);
    return reply(interaction, `Задачу уже взял ${userMention(row!.takenBy)}.`);
  }
  row = (await getTask(ctx.db, taskId))!;
  await interaction.update({
    embeds: [taskEmbed(row)],
    components: taskComponents(row),
    allowedMentions: { parse: [] },
  });
  await setTags(interaction.channel, row, TAG_IN_PROGRESS);
  await ctx.logger.log("tasks", "task_taken", {
    user: interaction.user,
    message: `#${taskId} «${taskTitle(row)}»`,
    jumpLink: interaction.message.url,
  });
  await interaction.followUp({
    content: "✅ Задача твоя. Когда закончишь, нажми «Завершить».",
    flags: MessageFlags.Ephemeral,
  });
}

async function complete(ctx: BotContext, interaction: MessageComponentInteraction, taskId: number) {
  let row = await getTask(ctx.db, taskId);
  if (row === null) return reply(interaction, "Задача не найдена.");
  if (row.status === "DONE") return reply(interaction, "Задача уже выполнена.");
  if (row.takenBy !== interaction.user.id) {
    return reply(interaction, `Завершить задачу может только тот, кто её взял: ${userMention(row.takenBy)}.`);
  }
  if (!(await completeTask(ctx.db, taskId, interaction.user.id))) {
    return reply(interaction, "Задача уже выполнена.");
  }
  row = (await getTask(ctx.db, taskId))!;
  await interaction.update({
    embeds: [taskEmbed(row)],
    components: taskComponents(row),
    allowedMentions: { parse: [] },
  });
  await ctx.logger.log("tasks", "task_completed", {
    user: interaction.user,
    message: `#${taskId} «${taskTitle(row)}»`,
    jumpLink: interaction.message.url,
  });
  await interaction.followUp({ content: "✅ Задача отмечена выполненной.", flags: MessageFlags.Ephemeral });
  await setTags(interaction.channel, row, TAG_DONE, true);
}

// ---------- удаление ----------

async function askDelete(ctx: BotContext, interaction: MessageComponentInteraction, taskId: number) {
  if (!(await isManager(ctx, interaction)))
    return reply(interaction, "Удалять задачи может только руководство.");
  const row = await getTask(ctx.db, taskId);
  if (row === null) return reply(interaction, "Задача не найдена.");
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel("Удалить")
      .setEmoji("🗑️")
      .setStyle(ButtonStyle.Danger)
      .setCustomId(`${PREFIX}delete-ok:${taskId}`),
    new ButtonBuilder()
      .setLabel("Отмена")
      .setStyle(ButtonStyle.Secondary)
      .setCustomId(`${PREFIX}delete-no:${taskId}`),
  );
  const embed = warningEmbed(
    "Удалить задачу?",
    `**${taskTitle(row)}**\nПубликация в форуме будет удалена, задача пропадёт из /stats. Отменить нельзя.`,
  );
  await interaction.reply({ embeds: [embed], components: [buttons], flags: MessageFlags.Ephemeral });
}

async function confirmDelete(ctx: BotContext, interaction: MessageComponentInteraction, taskId: number) {
  if (!(await isManager(ctx, interaction))) {
    await interaction.update({
      content: "Удалять задачи может только руководство.",
      embeds: [],
      components: [],
    });
    return;
  }
  await interaction.update({ content: "⏳ Удаляю задачу…", embeds: [], components: [] });
  await interaction.editReply({ content: await removeTask(ctx, interaction.user, taskId) });
}

/** Удаляет публикацию в форуме и запись задачи. Возвращает текст ответа. */
async function removeTask(ctx: BotContext, actor: User, taskId: number): Promise<string> {
  const row = await getTask(ctx.db, taskId);
  if (row === null) return "Задача не найдена: её уже удалили.";
  if (row.channelId) {
    try {
      const thread =
        ctx.client.channels.cache.get(row.channelId) ?? (await ctx.client.channels.fetch(row.channelId));
      await thread!.delete(`Задача #${taskId} удалена: ${actor.tag}`);
    } catch (error) {
      if (isForbidden(error)) {
        return "❌ Не удалось удалить публикацию: боту нужно право «Управлять ветками» в форуме задач.";
      }
      // NotFound: публикации уже нет
      if (!(error instanceof DiscordAPIError && error.status === 404)) throw error;
    }
  }
  if (!(await deleteTask(ctx.db, taskId))) return "Задача уже удалена.";
  await ctx.logger.log("tasks", "task_deleted", { user: actor, message: `#${taskId} «${taskTitle(row)}»` });
  return `🗑️ Задача #${taskId} «${taskTitle(row)}» удалена.`;
}

// ---------- маршрутизация ----------

async function onTaskButton(ctx: BotContext, interaction: MessageComponentInteraction) {
  const customId = interaction.customId ?? "";
  if (!customId.startsWith(PREFIX)) return;
  if (customId === NEW_ID) return guard(ctx, interaction, () => openForm(ctx, interaction));
  const rest = customId.slice(PREFIX.length);
  const colon = rest.indexOf(":");
  const action = colon === -1 ? rest : rest.slice(0, colon);
  const taskId = colon === -1 ? null : parseDigits(rest.slice(colon + 1));
  if (taskId === null) return;
  if (action === "take") return guard(ctx, interaction, () => take(ctx, interaction, taskId));
  if (action === "done") return guard(ctx, interaction, () => complete(ctx, interaction, taskId));
  if (action === "delete") return guard(ctx, interaction, () => askDelete(ctx, interaction, taskId));
  if (action === "delete-ok") return guard(ctx, interaction, () => confirmDelete(ctx, interaction, taskId));
  if (action === "delete-no") {
    return guard(ctx, interaction, () =>
      interaction.update({ content: "Удаление отменено.", embeds: [], components: [] }),
    );
  }
}

// ---------- /stats ----------

async function stats(ctx: BotContext, interaction: ChatInputCommandInteraction) {
  const since = new Date(Date.now() - STATS_DAYS * 86_400_000);
  const rows = await taskStats(ctx.db, mskIsoformat(since));
  const lines = rows.map(
    (r, i) =>
      `\`${i + 1}.\` <@${r.userId}> — взял **${r.taken}** · выполнил **${r.completed}** · ` +
      `в работе **${r.inProgress}**`,
  );
  let text = lines.join("\n") || "За этот период задач никто не брал.";
  if (Array.from(text).length > 4000) {
    const head = sliceChars(text, 3990);
    const cut = head.lastIndexOf("\n");
    text = (cut === -1 ? head : head.slice(0, cut)) + "\n…";
  }
  const sum = (key: "taken" | "completed" | "inProgress") => rows.reduce((total, r) => total + r[key], 0);
  const embed = infoEmbed(`📊 Задачи за ${STATS_DAYS} дней`, text);
  embed.addFields({
    name: "Итого",
    value: `Взято: ${sum("taken")} · выполнено: ${sum("completed")} · в работе сейчас: ${sum("inProgress")}`,
    inline: false,
  });
  embed.setFooter({ text: `С ${mskStrftime(since, "%d.%m.%Y %H:%M")} МСК. «В работе» — на текущий момент.` });
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

export const tasksModule: Module = {
  name: "tasks",
  commands: [
    {
      name: "задача-удалить",
      description: "Удалить задачу вместе с публикацией в форуме",
      options: [
        opt.integer("номер", "Номер задачи: в подвале публикации «Задача #…»", {
          required: true,
          min_value: 1,
        }),
      ],
      checks: [requires(isManagement, "Удалять задачи может только руководство.")],
      run: async (ctx, interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const taskId = interaction.options.getInteger("номер", true);
        await interaction.editReply({ content: await removeTask(ctx, interaction.user, taskId) });
      },
    },
    {
      name: "stats",
      description: `Статистика задач за ${STATS_DAYS} дней по исполнителям`,
      checks: [requires(isManagement, "Статистику задач смотрит только руководство.")],
      run: stats,
    },
  ],
  components: [
    { kind: "button", run: (ctx, raw) => onTaskButton(ctx, raw as MessageComponentInteraction) },
    {
      kind: "modal",
      run: async (ctx, raw) => {
        const interaction = raw as ModalSubmitInteraction;
        if (interaction.customId === FORM_ID)
          await guard(ctx, interaction, () => submitForm(ctx, interaction));
      },
    },
  ],
  events: [
    // Теги P1/P2/P3, «В работе», «Выполнено» в форуме задач: создать, если их нет.
    on(Events.ClientReady, "on_ready", async (ctx) => {
      const target = await forum(ctx);
      if (target === null) return;
      let created: string[];
      try {
        created = await ensureForumTags(target, TAGS);
      } catch (error) {
        if (!isTagProblem(error)) throw error;
        await ctx.logger.logException("event_error", error, {
          message: `Теги форума задач ${target.toString()}`,
        });
        return;
      }
      if (created.length > 0) {
        await ctx.logger.log("tasks", "setting_changed", {
          message: `В форуме задач ${target.toString()} созданы теги: ${created.join(", ")}`,
        });
      }
    }),
    // Публикацию удалили руками — удаляем и задачу, чтобы она не висела в /stats «в работе».
    on(Events.Raw, "on_raw_thread_delete", async (ctx, packet: GatewayDispatchPayload) => {
      if (packet.t !== "THREAD_DELETE") return;
      const row = await getTaskByThread(ctx.db, packet.d.id);
      if (row === null || !(await deleteTask(ctx.db, row.id))) return; // не задача, или бот уже удалил её сам
      await ctx.logger.log("tasks", "task_deleted", {
        message: `#${row.id} «${taskTitle(row)}»: публикацию удалили вручную`,
      });
    }),
  ],
};
