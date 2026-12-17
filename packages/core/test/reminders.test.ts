/** Напоминания (П9): расписания в поясе сервера и напоминания о контрактах. */
import { describe, expect, it } from "vitest";
import {
  checkContractReminders,
  checkReminder,
  checkSchedule,
  describeSchedule,
  dueContractReminders,
  nextDeadline,
  nextRun,
  parseContractReminders,
  zonedToUtc,
} from "../src/reminders";

const MSK = "Europe/Moscow";
const d = (s: string) => new Date(s);

describe("nextRun", () => {
  it("разово: только в будущем", () => {
    const s = { kind: "once" as const, at: "2026-12-20T18:30" };
    expect(nextRun(s, d("2026-12-17T00:00:00Z"), MSK)?.toISOString()).toBe("2026-12-20T15:30:00.000Z");
    expect(nextRun(s, d("2026-12-20T15:30:00Z"), MSK)).toBeNull();
  });
  it("ежедневно: сегодня, если время не прошло, иначе завтра", () => {
    const s = { kind: "daily" as const, time: "20:00" };
    expect(nextRun(s, d("2026-12-17T16:00:00Z"), MSK)?.toISOString()).toBe("2026-12-17T17:00:00.000Z");
    expect(nextRun(s, d("2026-12-17T17:00:00Z"), MSK)?.toISOString()).toBe("2026-12-18T17:00:00.000Z");
  });
  it("еженедельно: ближайший из дней", () => {
    // 17.12.2026 — четверг
    const s = { kind: "weekly" as const, time: "10:00", weekdays: [1, 3] };
    expect(nextRun(s, d("2026-12-17T12:00:00Z"), MSK)?.toISOString()).toBe("2026-12-21T07:00:00.000Z");
    expect(nextRun({ ...s, weekdays: [] }, d("2026-12-17T12:00:00Z"), MSK)).toBeNull();
  });
  it("интервал: шаг от начала", () => {
    const s = { kind: "interval" as const, at: "2026-12-17T10:00", every: 90 };
    expect(nextRun(s, d("2026-12-17T06:00:00Z"), MSK)?.toISOString()).toBe("2026-12-17T07:00:00.000Z");
    expect(nextRun(s, d("2026-12-17T07:00:00Z"), MSK)?.toISOString()).toBe("2026-12-17T08:30:00.000Z");
  });
  it("переход на летнее время: местное время сохраняется", () => {
    const s = { kind: "daily" as const, time: "09:00" };
    const tz = "Europe/Berlin";
    expect(nextRun(s, d("2027-03-27T12:00:00Z"), tz)?.toISOString()).toBe("2027-03-28T07:00:00.000Z");
    expect(nextRun(s, d("2027-03-26T12:00:00Z"), tz)?.toISOString()).toBe("2027-03-27T08:00:00.000Z");
    expect(zonedToUtc(2027, 1, 10, 9, 0, tz).toISOString()).toBe("2027-01-10T08:00:00.000Z");
  });
});

describe("проверки", () => {
  it("расписание", () => {
    expect(checkSchedule({ kind: "weekly", time: "20:00", weekdays: [3, 1, 3, 9] })).toEqual({
      value: { kind: "weekly", time: "20:00", weekdays: [1, 3] },
    });
    expect(checkSchedule({ kind: "interval", at: "2026-12-17T10:00", every: 2 })).toHaveProperty("error");
    expect(checkSchedule({ kind: "daily", time: "25:00" })).toHaveProperty("error");
    expect(describeSchedule({ kind: "interval", at: "2026-12-17T10:00", every: 120 })).toBe(
      "Каждые 2 ч с 2026-12-17 10:00",
    );
  });
  it("напоминание: канал или ЛС, упоминания только в канале", () => {
    const base = {
      title: " Сбор ",
      text: "Текст",
      color: "#ff0000",
      target: "channel",
      channelId: "123456789012345678",
      mentionRoles: ["223456789012345678", "x"],
      schedule: { kind: "daily", time: "20:00" },
    };
    expect(checkReminder(base)).toMatchObject({
      value: { title: "Сбор", color: 0xff0000, mentionRoles: ["223456789012345678"], userId: null },
    });
    expect(checkReminder({ ...base, target: "dm" })).toEqual({ error: "Выберите, кому писать в ЛС." });
    expect(checkReminder({ ...base, target: "dm", userId: "323456789012345678" })).toMatchObject({
      value: { channelId: null, mentionRoles: [] },
    });
    expect(checkReminder({ ...base, color: "red" })).toHaveProperty("error");
  });
});

describe("напоминания о контрактах", () => {
  const c = { ...parseContractReminders({ enabled: true }), weekday: 7, time: "20:00", before: [24, 2] };
  it("дедлайн и моменты напоминаний", () => {
    expect(nextDeadline(c, d("2026-12-17T00:00:00Z"), MSK).toISOString()).toBe("2026-12-20T17:00:00.000Z");
    const due = dueContractReminders(c, d("2026-12-19T16:59:00Z"), d("2026-12-19T17:00:30Z"), MSK);
    expect(due.map((x) => x.hours)).toEqual([24]);
    expect(dueContractReminders(c, d("2026-12-19T17:00:30Z"), d("2026-12-19T17:01:00Z"), MSK)).toEqual([]);
  });
  it("проверка формы", () => {
    const ok = checkContractReminders({ ...c, before: "2, 24", enabled: true });
    expect(ok).toMatchObject({ value: { before: [24, 2], enabled: true } });
    expect(checkContractReminders({ ...c, before: "0" })).toHaveProperty("error");
    expect(checkContractReminders({ ...c, before: "24", text: "{oops}" })).toEqual({
      error: "Нет переменных {oops}.",
    });
  });
});
