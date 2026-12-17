/**
 * Панель и сообщение стола блэкджека (модуль blackjack). Отдельно от модуля, чтобы реестр панелей
 * (`panels.ts`, `panelRegistry.ts`) брал панель без циклического импорта.
 */
import {
  type BlackjackSeat,
  type BlackjackState,
  formatScoin,
  handValue,
  OUTCOME_LABELS,
} from "@shelby/core";
import { baseEmbed, infoEmbed } from "@shelby/discord";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from "discord.js";

export const BJ_PREFIX = "bj:";
export const BJ_PLAY_ID = "bj:play";
export const BJ_BALANCE_ID = "bj:balance";

/** Панель в канале: «Сыграть» и «Баланс». custom_id не менять: панели остаются в каналах. */
export function panelPayload() {
  const embed = infoEmbed(
    "🃏 Блэкджек",
    "Игра против дилера-бота на **SCoin** — игровую валюту, отдельную от баллов.\n\n" +
      "Нажми «Сыграть» и сделай ставку: можно играть одному или подождать, пока к столу присоединятся другие " +
      "(у каждого своя ставка против дилера). Набери больше дилера, но не больше 21.\n\n" +
      "Победа — 1:1, блэкджек (21 с двух карт) — 3:2, ничья — ставка возвращается. Дилер добирает до 17.",
  );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(BJ_PLAY_ID)
      .setLabel("Сыграть")
      .setEmoji("🃏")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(BJ_BALANCE_ID)
      .setLabel("Баланс")
      .setEmoji("💰")
      .setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

const cards = (c: readonly string[]) => c.map((x) => `\`${x}\``).join(" ");

function seatLine(s: BlackjackSeat, reveal: boolean): string {
  const head = `<@${s.userId}> — ставка ${formatScoin(s.bet)}`;
  if (!s.cards.length) return head;
  const v = handValue(s.cards).total;
  const tail =
    s.outcome !== undefined
      ? ` — **${OUTCOME_LABELS[s.outcome]}**${s.payout ? `, +${formatScoin(s.payout)}` : ""}`
      : s.state === "bust"
        ? " — перебор"
        : s.state === "blackjack"
          ? " — блэкджек!"
          : s.state === "stood"
            ? " — хватит"
            : reveal
              ? ""
              : " — ходит";
  return `${head}\n${cards(s.cards)} (${v})${tail}`;
}

export type TableStatus = "waiting" | "playing" | "finished" | "cancelled";

/** Сообщение стола: игроки, карты, кнопки по состоянию. */
export function tablePayload(
  id: number,
  status: TableStatus,
  state: BlackjackState,
  opts: { deadline: Date | null; maxPlayers: number },
): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[]; allowedMentions: object } {
  const finished = status === "finished";
  const lines: string[] = [];
  if (status !== "waiting" && state.dealer.length) {
    const dealer = finished ? state.dealer : [state.dealer[0]!, "🂠"];
    const value = finished ? ` (${handValue(state.dealer).total})` : "";
    lines.push(`**Дилер:** ${cards(dealer)}${value}`);
  }
  lines.push(...state.seats.map((s) => seatLine(s, finished)));
  const at = opts.deadline ? `<t:${Math.floor(opts.deadline.getTime() / 1000)}:R>` : "";
  const footer =
    status === "waiting"
      ? `Ждём игроков (${state.seats.length}/${opts.maxPlayers}). Начнём ${at} или по кнопке ведущего.`
      : status === "playing"
        ? `Берите карту или остановитесь. Кто не успеет ${at}, остановится сам.`
        : status === "cancelled"
          ? "Стол закрыт, ставки возвращены."
          : "Игра окончена.";
  const title =
    status === "waiting"
      ? `🃏 Стол #${id}: набор`
      : status === "playing"
        ? `🃏 Стол #${id}`
        : `🃏 Стол #${id}: итог`;
  const color = finished ? 0x2b2d31 : status === "cancelled" ? 0xed4245 : 0x57f287;
  const embed = baseEmbed(title, `${lines.join("\n\n")}\n\n${footer}`, color);
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (status === "waiting") {
    if (state.seats.length < opts.maxPlayers)
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`bj:join:${id}`)
          .setLabel("Присоединиться")
          .setStyle(ButtonStyle.Primary),
      );
    row.addComponents(
      new ButtonBuilder().setCustomId(`bj:start:${id}`).setLabel("Начать").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`bj:leave:${id}`).setLabel("Выйти").setStyle(ButtonStyle.Secondary),
    );
  } else if (status === "playing") {
    row.addComponents(
      new ButtonBuilder().setCustomId(`bj:hit:${id}`).setLabel("Взять карту").setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`bj:stand:${id}`)
        .setLabel("Остановиться")
        .setStyle(ButtonStyle.Secondary),
    );
  }
  return { embeds: [embed], components: row.components.length ? [row] : [], allowedMentions: { parse: [] } };
}
