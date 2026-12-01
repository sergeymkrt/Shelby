/** VoiceActorTracker (перенос VoiceActorTrackerTest из tests/test_voice_contracts_panel.py) и лог команд. */
import { ApplicationCommandOptionType, AuditLogEvent } from "discord.js";
import { beforeAll, describe, expect, it } from "vitest";
import { formatOptions } from "../src/modules/audit";
import { setAuditSleep, VoiceActorTracker, type AuditEntry, type AuditSource } from "../src/shared/auditLog";

const MOVE = AuditLogEvent.MemberMove;

function entry(id: string, userId: string, count = 1, channelId: string | null = null, age = 5): AuditEntry {
  return {
    id,
    executor: { id: userId } as never,
    executorId: userId,
    targetId: null,
    createdAt: new Date(Date.now() - age * 1000),
    extra: { count, channel: channelId ? { id: channelId } : null },
  };
}

class FakeGuild implements AuditSource {
  entries: AuditEntry[] = [];
  async fetchAuditLogs() {
    const entries = [...this.entries];
    return { entries: { values: () => entries } };
  }
}

const actorId = (actor: unknown) =>
  actor && typeof actor === "object" ? (actor as { id: string }).id : actor;

describe("VoiceActorTracker", () => {
  beforeAll(() => setAuditSleep(async () => undefined));

  it("записи до запуска не приписываются новым событиям", async () => {
    const guild = new FakeGuild();
    const tracker = new VoiceActorTracker({ move: MOVE, disconnect: AuditLogEvent.MemberDisconnect });
    guild.entries = [entry("1", "50", 3, "9", 600)];
    await tracker.prime(guild);
    expect(await tracker.find(guild, MOVE, "9")).toBeNull();
  });

  it("новая запись и склеенное повторное перемещение", async () => {
    const guild = new FakeGuild();
    const tracker = new VoiceActorTracker({ move: MOVE, disconnect: AuditLogEvent.MemberDisconnect });
    await tracker.prime(guild);
    guild.entries = [entry("2", "50", 1, "9")];
    expect(actorId(await tracker.find(guild, MOVE, "9"))).toBe("50");
    // Та же запись без изменений — следующий переход участник сделал сам.
    expect(await tracker.find(guild, MOVE, "9")).toBeNull();
    // Discord склеил повторное перемещение: count вырос, время записи старое.
    guild.entries = [entry("2", "50", 2, "9", 300)];
    expect(actorId(await tracker.find(guild, MOVE, "9"))).toBe("50");
  });

  it("перемещение в другой канал не подходит", async () => {
    const guild = new FakeGuild();
    const tracker = new VoiceActorTracker({ move: MOVE, disconnect: AuditLogEvent.MemberDisconnect });
    await tracker.prime(guild);
    guild.entries = [entry("3", "50", 1, "8")];
    expect(await tracker.find(guild, MOVE, "9")).toBeNull();
  });

  it("два перемещения — по одному приращению на каждое", async () => {
    const guild = new FakeGuild();
    const tracker = new VoiceActorTracker({ move: MOVE, disconnect: AuditLogEvent.MemberDisconnect });
    guild.entries = [entry("4", "50", 1, "9")];
    await tracker.prime(guild);
    guild.entries = [entry("4", "50", 3, "9", 100)];
    expect(actorId(await tracker.find(guild, MOVE, "9"))).toBe("50");
    expect(actorId(await tracker.find(guild, MOVE, "9"))).toBe("50");
    expect(await tracker.find(guild, MOVE, "9")).toBeNull();
  });
});

describe("лог команд: параметры", () => {
  it("подкоманда: параметры листа, упоминания и True/False как в Python", () => {
    const interaction = {
      options: {
        data: [
          {
            type: ApplicationCommandOptionType.Subcommand,
            name: "выдать",
            options: [
              { name: "участник", type: ApplicationCommandOptionType.User, value: "5", user: { id: "5" } },
              { name: "количество", type: ApplicationCommandOptionType.Integer, value: 10 },
              { name: "пинг", type: ApplicationCommandOptionType.Boolean, value: false },
            ],
          },
        ],
      },
    };
    expect(formatOptions(interaction as never)).toBe("участник=<@5> количество=10 пинг=False");
  });
});
