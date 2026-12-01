/** Маршрутизация и ошибки — как on_slash_command_error, BaseView и tasks.loop старого бота. */
import { NoPermission, type CommandCheck } from "@shelby/discord";
import { describe, expect, it, vi } from "vitest";
import { Loop } from "../src/framework/loops";
import { Router } from "../src/framework/router";
import type { BotContext } from "../src/framework/types";

function makeCtx(settings: Record<string, unknown> = {}) {
  const exceptions: { action: string; message?: string | null }[] = [];
  const ctx = {
    env: {
      ownerId: "798548965258952765",
      serverId: "1",
      settings: { getSetting: async (key: string, d?: unknown) => (key in settings ? settings[key] : d) },
    },
    logger: {
      logException: async (action: string, _error: unknown, options: { message?: string | null }) => {
        exceptions.push({ action, message: options.message });
      },
    },
  } as unknown as BotContext;
  return { ctx, exceptions };
}

function commandInteraction(name: string) {
  const replies: string[] = [];
  const interaction = {
    commandName: name,
    user: { id: "5" },
    member: null,
    guild: null,
    channel: { toString: () => "<#9>" },
    replied: false,
    deferred: false,
    options: { data: [], getSubcommand: () => null, getSubcommandGroup: () => null },
    isChatInputCommand: () => true,
    reply: async (options: { content: string }) => {
      replies.push(options.content);
      interaction.replied = true;
    },
    followUp: async (options: { content: string }) => {
      replies.push(options.content);
    },
  };
  return { interaction, replies };
}

describe("Router: слэш-команды", () => {
  it("проверка прав не пройдена — её текст пользователю, без лога ошибки", async () => {
    const { ctx, exceptions } = makeCtx();
    const router = new Router();
    const deny: CommandCheck = async () => {
      throw new NoPermission("Только руководство.");
    };
    const run = vi.fn();
    router.addCommand({ name: "тест", description: "т", checks: [deny], run });
    const { interaction, replies } = commandInteraction("тест");
    await router.handle(ctx, interaction as never);
    expect(run).not.toHaveBeenCalled();
    expect(replies).toEqual(["Только руководство."]);
    expect(exceptions).toEqual([]);
  });

  it("«Доступ к командам»: роли выбраны, у вызвавшего их нет — отказ", async () => {
    const { ctx } = makeCtx({ command_access: { тест: ["1488650733023789227"] } });
    const router = new Router();
    router.addCommand({ name: "тест", description: "т", run: vi.fn() });
    const { interaction, replies } = commandInteraction("тест");
    await router.handle(ctx, interaction as never);
    expect(replies).toEqual(["Эта команда доступна только ролям, выбранным в настройках доступа."]);
  });

  it("ошибка в команде — slash_command_error в лог и «Произошла ошибка бота.»", async () => {
    const { ctx, exceptions } = makeCtx();
    const router = new Router();
    router.addCommand({
      name: "тест",
      description: "т",
      run: async () => {
        throw new Error("сломалось");
      },
    });
    const { interaction, replies } = commandInteraction("тест");
    await router.handle(ctx, interaction as never);
    expect(exceptions).toEqual([{ action: "slash_command_error", message: "Команда /тест" }]);
    expect(replies).toEqual(["Произошла ошибка бота."]);
  });

  it("слушатель вызова команд срабатывает и при отказе в правах", async () => {
    const { ctx } = makeCtx();
    const router = new Router();
    const seen: string[] = [];
    router.onSlashCommand("on_slash_command", async (_c, i) => {
      seen.push(i.commandName);
    });
    router.addCommand({
      name: "тест",
      description: "т",
      checks: [
        async () => {
          throw new NoPermission();
        },
      ],
      run: vi.fn(),
    });
    await router.handle(ctx, commandInteraction("тест").interaction as never);
    expect(seen).toEqual(["тест"]);
  });
});

describe("Router: постоянные кнопки", () => {
  it("ошибка — view_error «<View>, элемент <id>» и ответ по умолчанию", async () => {
    const { ctx, exceptions } = makeCtx();
    const router = new Router();
    router.addPersistent({
      customId: "med_claim",
      kind: "button",
      owner: "ThreadActionsView",
      run: async () => {
        throw new Error("x");
      },
    });
    const replies: string[] = [];
    const interaction = {
      customId: "med_claim",
      user: { id: "5" },
      replied: false,
      deferred: false,
      isChatInputCommand: () => false,
      isAutocomplete: () => false,
      isButton: () => true,
      reply: async (o: { content: string }) => void replies.push(o.content),
    };
    await router.handle(ctx, interaction as never);
    expect(exceptions).toEqual([{ action: "view_error", message: "ThreadActionsView, элемент med_claim" }]);
    expect(replies).toEqual(["Ошибка при обработке кнопки."]);
  });
});

describe("Loop", () => {
  it("необработанная ошибка останавливает планировщик (как tasks.loop)", async () => {
    const loop = new Loop({
      cog: "Games",
      name: "scheduler",
      intervalMs: 20_000,
      run: async () => {
        throw new Error("x");
      },
    });
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    loop.start({} as BotContext);
    await vi.waitFor(() => expect(loop.isRunning()).toBe(false));
    stderr.mockRestore();
    expect(loop.nextIteration()).toBeNull();
  });

  it("после прогона известно время следующего", async () => {
    let runs = 0;
    const loop = new Loop({
      cog: "Birthdays",
      name: "scheduler",
      intervalMs: 60_000,
      run: async () => {
        runs++;
      },
    });
    loop.start({} as BotContext);
    await vi.waitFor(() => expect(loop.nextIteration()).not.toBeNull());
    expect(runs).toBe(1);
    expect(loop.nextIteration()!.getTime() - Date.now()).toBeGreaterThan(55_000);
    loop.stop();
    expect(loop.isRunning()).toBe(false);
  });
});
