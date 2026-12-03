/** Раздел /настройки → «Транспорт»: каталог машин, канал живого списка, лимит броней (build_transport). */
import { pyStrip, sanitizeSingleLine, Setting, sliceChars } from "@shelby/core";
import {
  addVehicle,
  getBooking,
  getVehicle,
  listVehicles,
  releaseBooking,
  setVehicleRoles,
  setVehicleStatus,
  toId,
  updateVehicle,
  vehicleHistory,
  type VehicleRow,
} from "@shelby/db";
import { discordErrorText, infoEmbed, resolveChannel } from "@shelby/discord";
import {
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  DiscordAPIError,
  MessageFlags,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  type EmbedBuilder,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
  type User,
} from "discord.js";
import { showModal } from "../../../framework/modals";
import { selectValues } from "../../../framework/panel";
import {
  getLimit,
  KIND_MAX,
  MAX_LIMIT,
  NAME_MAX,
  PLATE_MAX,
  publishPanel,
  refreshPanel,
  vehicleRoles,
  vehicleTitle,
} from "../../../shared/transport";
import { channelText, rolesText } from "../format";
import type { PanelInteraction } from "../../../framework/panel";
import type { SettingsPanel } from "../panel";

const NOT_FOUND = "❌ Машина не найдена.";

/** Машина, выбранная в разделе (self.vehicle_id). */
const selectedId = (panel: SettingsPanel) => (panel.state.vehicleId as number | null | undefined) ?? null;

async function selectedVehicle(panel: SettingsPanel): Promise<VehicleRow | null> {
  const id = selectedId(panel);
  return id ? getVehicle(panel.ctx.db, id) : null;
}

export async function buildTransport(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const embed = infoEmbed(
    "",
    "Бот держит в канале одно сообщение со списком машин: 🟢 свободна, 🔴 занята (кем и до скольки), " +
      "⚫ на ремонте. Семья жмёт «🚗 Забронировать», выбирает машину и срок (30 мин – 3 ч). За 5 минут до " +
      "конца бот напоминает в ЛС, по истечении машина освобождается сама. Руководство может освободить " +
      "любую бронь кнопкой «🔓 Освободить» в списке.\n\n" +
      "Выбери машину в списке ниже, чтобы изменить её, отправить на ремонт, удалить или ограничить ролями.",
  );
  const vehicles = await listVehicles(ctx.db);
  if (!vehicles.some((v) => v.id === selectedId(panel))) panel.state.vehicleId = null;
  const catalog = vehicles
    .map(
      (v) =>
        vehicleTitle(v) + (v.plate ? ` \`${v.plate}\`` : "") + (v.status === "REPAIR" ? " — ремонт" : ""),
    )
    .join("\n");
  embed.addFields(
    { name: `Машины (${vehicles.length})`, value: sliceChars(catalog || "пока нет", 1024), inline: false },
    {
      name: "Канал списка",
      value: channelText(await ctx.settings.getSetting(Setting.TRANSPORT_CHANNEL)),
      inline: true,
    },
  );
  const limit = await getLimit(ctx.settings);
  embed.addFields({ name: "Броней на человека", value: limit ? String(limit) : "без лимита", inline: true });

  const selected = await selectedVehicle(panel);
  if (vehicles.length > 0) {
    const select = new StringSelectMenuBuilder().setPlaceholder("Выбери машину").addOptions(
      vehicles.slice(0, 25).map((v) => ({
        label: sliceChars(v.name, 100),
        value: String(v.id),
        ...(v.plate ? { description: v.plate } : {}),
        default: v.id === selectedId(panel),
      })),
    );
    panel.items.select(
      select,
      async (i) => {
        panel.state.vehicleId = Number(selectValues(i)[0]);
        panel.confirm = null;
        await panel.rerender(i);
      },
      1,
    );
  }
  if (selected !== null) {
    const roles = vehicleRoles(selected);
    const history = await vehicleHistory(ctx.db, selected.id);
    const lines = history.map(
      (b) =>
        `<@${b.userId}> ${b.startedAt.slice(0, 16).replace("T", " ")}` + (b.releasedAt ? "" : " — сейчас"),
    );
    embed.addFields({
      name: `Выбрана: ${vehicleTitle(selected)}`,
      value: sliceChars(
        `Тип: ${selected.kind || "—"} · номер: ${selected.plate || "—"}\n` +
          `Кто может брать: ${roles.length > 0 ? rolesText(roles) : "вся семья"}\n` +
          "Последние брони:\n" +
          (lines.join("\n") || "ещё не брали"),
        1024,
      ),
      inline: false,
    });
  }
  const repair = selected !== null && selected.status === "REPAIR";
  panel.items.button("Добавить", (i) => openVehicleModal(panel, i, null), 2, ButtonStyle.Success, {
    emoji: "➕",
  });
  panel.items.button(
    "Изменить",
    async (i) => {
      const vehicle = await selectedVehicle(panel);
      if (vehicle === null) return panel.rerender(i, NOT_FOUND);
      await openVehicleModal(panel, i, vehicle);
    },
    2,
    ButtonStyle.Primary,
    { disabled: selected === null },
  );
  panel.items.button(
    repair ? "Вернуть из ремонта" : "На ремонт",
    (i) => onRepair(panel, i),
    2,
    ButtonStyle.Secondary,
    {
      disabled: selected === null,
    },
  );
  panel.items.button(
    panel.confirm === "vehicle_delete" ? "Точно удалить?" : "Удалить",
    (i) => onDelete(panel, i),
    2,
    ButtonStyle.Danger,
    { disabled: selected === null },
  );
  panel.items.button("Лимит броней", (i) => openLimitModal(panel, i), 2, ButtonStyle.Secondary);
  panel.items.select(
    new ChannelSelectMenuBuilder()
      .setPlaceholder("Опубликовать список транспорта в…")
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
    (i) => onChannel(panel, i),
    3,
  );
  if (selected !== null) {
    const select = new RoleSelectMenuBuilder()
      .setPlaceholder(sliceChars(`Кто может брать «${selected.name}» (пусто — вся семья)`, 150))
      .setMinValues(0)
      .setMaxValues(25);
    const roles = vehicleRoles(selected);
    if (roles.length > 0) select.setDefaultRoles(roles);
    panel.items.select(select, (i) => onRoles(panel, i), 4);
  }
  return embed;
}

/** Лог, обновление живого списка и перерисовка панели (transport_changed). */
async function transportChanged(
  panel: SettingsPanel,
  interaction: PanelInteraction,
  actor: User,
  action: string,
  text: string,
  note: string,
) {
  await panel.ctx.logger.log("transport", action, { actor, message: text });
  const problem = await refreshPanel(panel.ctx);
  await panel.rerender(interaction, note + (problem ? `\n⚠️ ${problem}` : ""));
}

/** Снимает активную бронь машины (перед ремонтом или удалением). Возвращает пометку для ответа. */
async function freeVehicle(panel: SettingsPanel, vehicle: VehicleRow, actor: User): Promise<string> {
  const ctx = panel.ctx;
  if (!vehicle.bookingId) return "";
  const booking = await getBooking(ctx.db, vehicle.bookingId);
  if (booking === null || !(await releaseBooking(ctx.db, booking.id, { by: actor.id, reason: "staff" }))) {
    return "";
  }
  try {
    const user = ctx.client.users.cache.get(booking.userId) ?? (await ctx.client.users.fetch(booking.userId));
    await user.send(`🔓 Руководство освободило твою бронь: ${vehicleTitle(vehicle)}.`);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
  return ` Бронь <@${booking.userId}> снята.`;
}

async function onRepair(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const vehicle = await selectedVehicle(panel);
  if (vehicle === null) return panel.rerender(interaction, NOT_FOUND);
  const toRepair = vehicle.status !== "REPAIR";
  const freed = toRepair ? await freeVehicle(panel, vehicle, interaction.user) : "";
  await setVehicleStatus(panel.ctx.db, vehicle.id, toRepair ? "REPAIR" : "ACTIVE");
  const text = `${vehicle.name}: ` + (toRepair ? "на ремонте" : "вернулась из ремонта");
  await transportChanged(
    panel,
    interaction,
    interaction.user,
    "vehicle_updated",
    text,
    `✅ ${text}.${freed}`,
  );
}

async function onDelete(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const vehicle = await selectedVehicle(panel);
  if (vehicle === null) return panel.rerender(interaction, NOT_FOUND);
  if (panel.confirm !== "vehicle_delete") {
    panel.confirm = "vehicle_delete";
    return panel.rerender(
      interaction,
      `Нажми ещё раз, чтобы удалить «${vehicle.name}». История броней останется.`,
    );
  }
  panel.confirm = null;
  const freed = await freeVehicle(panel, vehicle, interaction.user);
  await setVehicleStatus(panel.ctx.db, vehicle.id, "DELETED");
  panel.state.vehicleId = null;
  await transportChanged(
    panel,
    interaction,
    interaction.user,
    "vehicle_deleted",
    vehicle.name,
    `✅ «${vehicle.name}» удалена.${freed}`,
  );
}

async function onRoles(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const vehicle = await selectedVehicle(panel);
  if (vehicle === null) return panel.rerender(interaction, NOT_FOUND);
  const ids = selectValues(interaction).filter((id) => id !== interaction.guildId); // без @everyone
  await setVehicleRoles(panel.ctx.db, vehicle.id, ids);
  const who = ids.length > 0 ? rolesText(ids) : "вся семья";
  await transportChanged(
    panel,
    interaction,
    interaction.user,
    "vehicle_updated",
    `${vehicle.name}: кто может брать — ${who}`,
    `✅ «${vehicle.name}» может брать: ${who}.`,
  );
}

async function onChannel(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  await interaction.deferUpdate();
  const channel = await resolveChannel(panel.ctx.client, toId(selectValues(interaction)[0]));
  if (channel === null || !channel.isSendable()) return panel.rerender(interaction, "❌ Канал не найден.");
  let message;
  try {
    message = await publishPanel(panel.ctx, channel);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return panel.rerender(interaction, `❌ Не удалось опубликовать: ${discordErrorText(error)}`);
  }
  await panel.logChange(interaction.user, `Список транспорта опубликован: ${message.url}`);
  await panel.rerender(interaction, `✅ Список опубликован: ${message.url}`);
}

const text = (submitted: ModalSubmitInteraction, id: string) => {
  try {
    return submitted.fields.getTextInputValue(id) ?? "";
  } catch {
    return "";
  }
};

/** VehicleModal: добавить машину (vehicle = null) или изменить выбранную. */
async function openVehicleModal(
  panel: SettingsPanel,
  interaction: MessageComponentInteraction,
  vehicle: VehicleRow | null,
) {
  const ctx = panel.ctx;
  await showModal(ctx, interaction, {
    owner: "VehicleModal",
    title: vehicle ? "Изменить машину" : "Добавить машину",
    fields: [
      {
        customId: "name",
        label: "Название",
        maxLength: NAME_MAX,
        value: vehicle?.name ?? "",
        placeholder: "Например: Buffalo STX",
      },
      {
        customId: "kind",
        label: "Тип",
        maxLength: KIND_MAX,
        required: false,
        value: vehicle?.kind ?? "",
        placeholder: "Авто, вертолёт, лодка, мото, грузовик",
      },
      {
        customId: "plate",
        label: "Номер",
        maxLength: PLATE_MAX,
        required: false,
        value: vehicle?.plate ?? "",
      },
    ],
    onSubmit: async (submitted) => {
      const name = sanitizeSingleLine(text(submitted, "name"), NAME_MAX);
      const kind = sanitizeSingleLine(text(submitted, "kind"), KIND_MAX) || null;
      const plate = sanitizeSingleLine(text(submitted, "plate"), PLATE_MAX) || null;
      if (!name) {
        await submitted.reply({ content: "Название не может быть пустым.", flags: MessageFlags.Ephemeral });
        return;
      }
      let action: string;
      let note: string;
      if (vehicle === null) {
        panel.state.vehicleId = await addVehicle(ctx.db, { name, kind, plate });
        [action, note] = ["vehicle_added", `✅ Добавлена: ${name}.`];
      } else {
        await updateVehicle(ctx.db, vehicle.id, { name, kind, plate });
        [action, note] = ["vehicle_updated", `✅ Сохранено: ${name}.`];
      }
      const logText = name + (kind ? ` (${kind})` : "") + (plate ? `, номер ${plate}` : "");
      await transportChanged(panel, submitted, submitted.user, action, logText, note);
    },
  });
}

/** TransportLimitModal. */
async function openLimitModal(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const ctx = panel.ctx;
  await showModal(ctx, interaction, {
    owner: "TransportLimitModal",
    title: "Лимит броней",
    fields: [
      {
        // Discord: не длиннее 45 символов
        customId: "limit",
        label: "Машин на человека одновременно",
        placeholder: `0 — без лимита, максимум ${MAX_LIMIT}`,
        maxLength: 2,
        value: String(await getLimit(ctx.settings)),
      },
    ],
    onSubmit: async (submitted) => {
      const raw = pyStrip(text(submitted, "limit"));
      if (!/^\d+$/.test(raw) || Number(raw) > MAX_LIMIT) {
        await submitted.reply({
          content: `Нужно целое число от 0 до ${MAX_LIMIT}.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const limit = Number(raw);
      await ctx.settings.setSetting(Setting.TRANSPORT_LIMIT, limit, submitted.user.id);
      const note = `Лимит броней транспорта: ${limit || "без лимита"}`;
      await panel.logChange(submitted.user, note);
      const problem = await refreshPanel(ctx);
      await panel.rerender(submitted, `✅ ${note}.` + (problem ? `\n⚠️ ${problem}` : ""));
    },
  });
}
