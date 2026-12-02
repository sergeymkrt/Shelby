/** Контракты против старого бота (fixtures/python-parity.json): настройки, числа, подача, выплаты, эмбеды. */
import { readFileSync } from "node:fs";
import {
  buildPayoutFile,
  ContractError,
  DEFAULTS,
  describeValue,
  FieldError,
  formatMoney,
  formatNumber,
  formatQuantity,
  optionPriceText,
  parseField,
  parseQuantity,
  periodBounds,
  resolveQuantity,
  settingsFromRaw,
  SPECS,
  totalAmount,
  validateLink,
  validateStatic,
  zone,
  type Category,
  type ContractSettings,
  type Report,
  type SettingName,
} from "@shelby/core";
import type { APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { panelMessage, reportButtons, reportEmbed } from "../src/shared/contracts/notifier";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);
const data = fixtures.item16;

function embedView(embed: { toJSON(): APIEmbed }) {
  const json = embed.toJSON();
  const view: Record<string, unknown> = {};
  for (const key of ["title", "description", "color", "fields", "footer"] as const) {
    if (json[key] !== undefined && json[key] !== null && json[key] !== "") view[key] = json[key];
  }
  if (view.footer) view.footer = { text: (view.footer as { text: string }).text };
  return view;
}

interface ButtonView {
  style?: number;
  label?: string;
  custom_id?: string;
  emoji?: { name?: string | null };
}
const button = (c: ButtonView) => ({
  style: c.style,
  label: c.label ?? null,
  custom_id: c.custom_id,
  emoji: c.emoji?.name ?? null,
});

/** Результат как в образце: {ok, value} или {ok: false, error}. */
function attempt(run: () => unknown) {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    if (error instanceof ContractError) return { ok: false, error: error.message };
    if (error instanceof FieldError) return { ok: false, error: error.message };
    throw error;
  }
}

const settings = (patch: Partial<ContractSettings> = {}) => ({ ...DEFAULTS, ...patch }) as ContractSettings;

describe(`контракты совпадают с Python (${fixtures.source})`, () => {
  it.each(data.fields)("поле $name = $raw", ({ name, raw, result }) => {
    const ours = attempt(() => parseField(name as SettingName, raw));
    if (!result.ok && name === "static_id_pattern") {
      // Текст ошибки re.compile у Python свой; проверяем, что шаблон тоже отклонён.
      expect(ours.ok).toBe(false);
      return;
    }
    // ID канала у нас строкой (Discord ID), в Python — int.
    if (SPECS[name as SettingName].kind === "channel" && result.ok && result.value !== null) {
      expect(ours).toEqual({ ok: true, value: String(result.value) });
      return;
    }
    expect(ours).toEqual(result);
  });

  it.each(data.settings_raw)("настройки из $raw", ({ raw, result }) => {
    expect(settingsFromRaw(raw)).toEqual(result);
  });

  it.each(data.describe)("описание $name = $value", ({ name, value, result }) => {
    expect(describeValue(name as SettingName, value)).toBe(result);
  });

  it.each(data.numbers)("число $value, $locale", ({ value, locale, number, money_prefix, money_suffix }) => {
    expect(formatNumber(value, { number_locale: locale })).toBe(number);
    expect(formatMoney(value, settings({ number_locale: locale }))).toBe(money_prefix);
    expect(
      formatMoney(
        value,
        settings({ number_locale: locale, currency_position: "suffix", currency_symbol: "" }),
      ),
    ).toBe(money_suffix);
  });

  it("количество и цена текстом", () => {
    for (const { q, unit, result } of data.quantity_text)
      expect(formatQuantity(q, unit, DEFAULTS)).toBe(result);
    for (const { option, result } of data.price_text) expect(optionPriceText(option, DEFAULTS)).toBe(result);
  });

  it.each(data.parse_quantity)("количество «$text»", ({ text, result }) => {
    const ours = attempt(() => parseQuantity(text));
    expect(ours.ok).toBe(result.ok);
    if (result.ok) expect(ours.value).toBe(Number(result.value));
    else expect(ours).toEqual(result);
  });

  it.each(data.resolve_quantity.map((c, i) => [i, c] as const))(
    "количество в отчёте %i",
    (_, { option, qty, alt, result }) => {
      const ours = attempt(() =>
        resolveQuantity(
          {
            pricing: option.pricing,
            unit: option.unit,
            allowFractional: option.allow_fractional,
            altUnitLabel: option.alt_unit_label,
            altUnitFactor: option.alt_unit_factor,
            minQuantity: option.min_quantity,
            maxQuantity: option.max_quantity,
          },
          qty,
          alt,
        ),
      );
      expect(ours).toEqual(result);
    },
  );

  it.each(data.totals)("сумма $price × $quantity", ({ price, quantity, result }) => {
    expect(totalAmount(price, quantity)).toBe(result);
  });

  it.each(data.statics)("статик «$raw», шаблон $pattern", ({ raw, pattern, result }) => {
    expect(attempt(() => validateStatic(raw, settings({ static_id_pattern: pattern })))).toEqual(result);
  });

  it.each(data.links)("ссылка $raw", ({ raw, result }) => {
    expect(attempt(() => validateLink(raw))).toEqual(result);
  });

  it.each(data.periods)("период $args", ({ args, result }) => {
    const [period, from, to, tz] = args as [string | null, string | null, string | null, string];
    expect(attempt(() => periodBounds(period, from, to, zone(tz), new Date(data.period_now)))).toEqual(
      result,
    );
  });

  it.each(data.payout_files.map((c, i) => [i, c] as const))("файл выплаты %i", (_, c) => {
    const rows =
      "empty" in c
        ? []
        : [
            { staticId: "111", memberId: "1488650733023789227", totalAmount: 100, categoryName: "Рыбалка" },
            { staticId: "222", memberId: "2", totalAmount: 50, categoryName: "Охота" },
            { staticId: "111", memberId: "1488650733023789227", totalAmount: 25, categoryName: "Охота" },
            { staticId: "333", memberId: "2", totalAmount: 5, categoryName: "Охота" },
          ];
    const file = buildPayoutFile(rows, {
      when: new Date(data.payout_when),
      tz: zone(c.tz),
      groupBy: c.group_by,
      header: c.header,
      lineTemplate: c.template,
      namePattern: c.pattern,
      multiCategoryComment: "empty" in c ? "m" : "Массовая",
    });
    expect({ name: file.name, content: file.content, total: file.total, lines: file.lines.length }).toEqual(
      c.result,
    );
  });

  it.each(data.report_embeds.map((c, i) => [i, c] as const))(
    "эмбед отчёта %i",
    (_, { report, image, embed }) => {
      const row = {
        id: report.id,
        categoryName: report.category_name,
        optionName: report.option_name,
        memberId: String(report.member_id),
        staticId: report.static_id,
        unit: report.unit,
        quantity: report.quantity,
        totalAmount: report.total_amount,
        imageUrl: report.image_url,
      } as Report;
      expect(embedView(reportEmbed(row, DEFAULTS, image))).toEqual(embed);
    },
  );

  it.each(data.report_buttons)(
    "кнопки отчёта: ждёт $pending, в бакете $stored",
    ({ pending, stored, buttons }) => {
      const ours = reportButtons(17, pending, stored).map((b) => button(b.toJSON() as ButtonView));
      expect(ours).toEqual((buttons as ButtonView[]).map(button));
    },
  );

  const variants: Partial<ContractSettings>[] = [
    {},
    { currency_position: "suffix", currency_symbol: "₽", number_locale: "ru-RU" },
    { screenshot_required: false, allow_screenshot_link: false, static_id_label: "Ваш ID" },
    { screenshot_required: false },
    { allow_screenshot_link: false },
  ];
  const categories: Category[] = Array.from({ length: 26 }, (_, k) => {
    const i = k + 1;
    return { id: i, name: `Категория ${i}`, emoji: i % 2 ? "🎣" : null, optionsCount: i % 4 } as Category;
  });

  it.each(data.panels.map((c, i) => [i, c] as const))(
    "панель подачи %i",
    (_, { variant, count, embed, rows }) => {
      const { embed: ours, components } = panelMessage(
        settings(variants[variant]),
        categories.slice(0, count),
      );
      expect(embedView(ours)).toEqual(embed);
      expect(components.map((r) => (r.toJSON().components as ButtonView[]).map(button))).toEqual(
        (rows as ButtonView[][]).map((r) => r.map(button)),
      );
    },
  );
});
