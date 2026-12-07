/** Поиск по разделам /настройки: по названию и описанию раздела. */

const normalize = (text: string) => text.toLowerCase().replaceAll("ё", "е");

/** Слово запроса без окончания: «роль» находит «роли», «выговор» — «выговоры». */
const stem = (word: string) => (word.length >= 4 ? word.replace(/[аеиоуыэюяйь]{1,2}$/, "") : word);

/**
 * Ключи разделов, где есть все слова запроса. Сначала те, где они в названии; точное название — только оно.
 * sections — ключ, название и описание в порядке списка.
 */
export function searchSections(query: string, sections: [string, string, string][]): string[] {
  const words = normalize(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return [];
  const exact = sections.find(([, label]) => normalize(label) === normalize(query.trim()));
  if (exact) return [exact[0]];
  const stems = words.map(stem);
  const matches = (text: string) => stems.every((word) => normalize(text).includes(word));
  const byLabel = sections.filter(([, label]) => matches(label));
  const byText = sections.filter((s) => !byLabel.includes(s) && matches(`${s[1]} ${s[2]}`));
  return [...byLabel, ...byText].map(([key]) => key);
}
