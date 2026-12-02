/** Заявки в семью против старого бота (fixtures/python-parity.json). */
import { readFileSync } from "node:fs";
import {
  cooldownEnd,
  cooldownMinutes,
  formatMinutes,
  mskIsoformat,
  parseIso,
  parsePeriod,
  reasonCounts,
  summarize,
  type Decision,
} from "@shelby/core";
import type { ApplicationRow } from "@shelby/db";
import type { APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { overviewEmbed, recruiterEmbed } from "../src/modules/verification";
import { buildApplicationEmbed, renderWelcome } from "../src/shared/applications";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);
const data = fixtures.item14;

function embedView(embed: { toJSON(): APIEmbed }) {
  const json = embed.toJSON();
  const view: Record<string, unknown> = {};
  for (const key of ["title", "description", "color", "fields", "footer"] as const) {
    if (json[key] !== undefined && json[key] !== null) view[key] = json[key];
  }
  if (view.footer) view.footer = { text: (view.footer as { text: string }).text };
  return view;
}

const id = (v: number | string | null) => (v === null ? null : String(v));

const decisions: Decision[] = data.decisions.map((d) => ({
  discordId: String(d.discord_id),
  status: d.status,
  acceptedBy: id(d.accepted_by),
  rejectedBy: id(d.rejected_by),
  rejectReason: d.reject_reason,
  updatedAt: d.updated_at,
}));
const recruiter = { mention: "<@7>", displayName: "Рекрутёр $&" };

describe(`заявки в семью совпадают с Python (${fixtures.source})`, () => {
  it.each(data.apps.map((c, i) => [i, c] as const))("эмбед заявки %i", (_, { row, embed }) => {
    const app = {
      id: row.id,
      discordId: String(row.discord_id),
      username: row.username,
      status: row.status,
      age: row.age,
      birthday: row.birthday,
      faction: row.faction,
      realName: row.real_name,
      static: row.static,
      inGameNick: row.in_game_nick,
      source: row.source,
      claimedBy: id(row.claimed_by),
      acceptedBy: id(row.accepted_by),
      rejectedBy: id(row.rejected_by),
      rejectReason: row.reject_reason,
    } as ApplicationRow;
    expect(embedView(buildApplicationEmbed(app))).toEqual(embed);
  });

  it.each(data.periods)("период $args", ({ args, result }) => {
    const [period, since, until] = args as [string, string | null, string | null];
    const p = parsePeriod(period, since, until, parseIso(data.period_now)!);
    const iso = (d: Date | null) => (d ? mskIsoformat(d) : null);
    // Date в JS хранит миллисекунды, а не микросекунды: «.123456» сравниваем как «.123000».
    const ms = (v: string | null) => (v ? v.replace(/\.(\d{3})\d{3}\+/, ".$1000+") : v);
    expect([iso(p.since), iso(p.until), p.label, p.error]).toEqual([
      ms(result[0]!),
      ms(result[1]!),
      result[2],
      result[3],
    ]);
  });

  it("сводка и причины отказов", () => {
    expect(summarize(decisions)).toEqual(
      data.summary.map((s) => ({ userId: s.user_id, accepted: s.accepted, rejected: s.rejected })),
    );
    expect(reasonCounts(decisions)).toEqual(data.reasons);
  });

  it("эмбеды статистики", () => {
    const own = decisions.filter((d) => d.acceptedBy === "7" || d.rejectedBy === "7");
    expect(embedView(recruiterEmbed(own, recruiter, "за всё время"))).toEqual(data.recruiter_embed);
    expect(embedView(recruiterEmbed(decisions, recruiter, "с 01.11.2026"))).toEqual(data.recruiter_many);
    expect(embedView(recruiterEmbed([], recruiter, "за 7 дней"))).toEqual(data.recruiter_empty);
    expect(embedView(overviewEmbed(decisions, "за 30 дней"))).toEqual(data.overview);
    expect(embedView(overviewEmbed([], "за всё время"))).toEqual(data.overview_empty);
  });

  // 5.0 в настройке Python отличает от 5, а JSON в JS — нет: этот случай не сравниваем.
  it.each(data.cooldown_minutes.filter((c) => c.value !== 5))(
    "КД из настройки $value",
    ({ value, result }) => {
      expect(cooldownMinutes(value)).toBe(result);
    },
  );

  it.each(data.cooldown_end)("конец КД $at + $minutes", ({ at, minutes, result }) => {
    const end = cooldownEnd(at, minutes);
    expect(end ? mskIsoformat(end) : null).toBe(result);
  });

  it.each(data.format_minutes)("$n минут", ({ n, result }) => {
    expect(formatMinutes(n)).toBe(result);
  });

  it("текст приветствия: замены без спецсимволов $", () => {
    expect(renderWelcome("{user} {channel} {server} {user}", "<@1> $&", "5", "S $'")).toBe(
      "<@1> $& <#5> S $' <@1> $&",
    );
  });
});
