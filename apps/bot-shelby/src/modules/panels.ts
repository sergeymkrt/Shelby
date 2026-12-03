/**
 * Модуль panels (новый, после перехода со старого бота): /панели-обновить правит на месте все панели
 * бота там, где они выложены (shared/panels.ts).
 */
import { baseEmbed, isManagement, requires } from "@shelby/discord";
import { MessageFlags } from "discord.js";
import type { Module } from "../framework/types";
import { refreshAllPanels } from "../shared/panels";

/** Один прогон за раз: параллельный поиск и правка одних и тех же сообщений не нужны. */
let running: Promise<unknown> = Promise.resolve();

export const panelsModule: Module = {
  name: "panels",
  commands: [
    {
      name: "панели-обновить",
      description: "Обновить все панели бота там, где они выложены",
      guildOnly: true,
      checks: [requires(isManagement, "Обновлять панели может только руководство.")],
      run: async (ctx, interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const next = running.then(() => refreshAllPanels(ctx));
        running = next.catch(() => undefined);
        const lines = await next;
        const text = Array.from(lines.join("\n")).slice(0, 4000).join("");
        await interaction.editReply({ embeds: [baseEmbed("🔄 Панели бота", text)] });
        await ctx.logger.log("settings", "panels_refreshed", {
          actor: interaction.user,
          message: lines.join("\n"),
        });
      },
    },
  ],
};
