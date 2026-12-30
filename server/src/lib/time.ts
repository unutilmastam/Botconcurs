/** Bazada UTC, ekranda Asia/Tashkent (UTC+5, yozgi vaqt yo'q). */
export const TZ_OFFSET_MIN = 5 * 60;

export function tashkentParts(d: Date): { y: number; m: number; d: number; hh: number; mm: number } {
  const t = new Date(d.getTime() + TZ_OFFSET_MIN * 60_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes() };
}

const p2 = (n: number): string => String(n).padStart(2, '0');

/** 30.12.2026 09:43 */
export function fmtTashkent(d: Date): string {
  const t = tashkentParts(d);
  return `${p2(t.d)}.${p2(t.m)}.${t.y} ${p2(t.hh)}:${p2(t.mm)}`;
}

export function fmtDate(d: Date): string {
  const t = tashkentParts(d);
  return `${p2(t.d)}.${p2(t.m)}.${t.y}`;
}

/** Toshkent bo'yicha kun kaliti: 2026-12-30 */
export function dayKey(d: Date): string {
  const t = tashkentParts(d);
  return `${t.y}-${p2(t.m)}-${p2(t.d)}`;
}
