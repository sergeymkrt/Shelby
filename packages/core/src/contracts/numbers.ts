/** repr(float) в Python: кратчайшая запись, как String(number) в JS, но с другим видом экспоненты. */
export function pyFloatRepr(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e16) return `${value}.0`;
  const text = String(value);
  const match = /^(-?[\d.]+)e([+-])(\d+)$/.exec(text);
  if (!match) return text;
  return `${match[1]}e${match[2]}${match[3]!.padStart(2, "0")}`;
}
