/** Telegram kontaktidan kelgan raqamni +998901234567 ko'rinishiga keltiradi. */
export function normPhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 9) return '+998' + d;
  return '+' + d;
}

/** +998 90 123 45 67 */
export function nicePhone(p: string): string {
  const d = p.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('998')) return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  return p;
}

/** BARFF-000127 */
export function participantCode(seq: number): string {
  return 'BARFF-' + String(seq).padStart(6, '0');
}

/** Ism: 2–60 belgi, harflar, bo'sh joy, apostrof, defis. */
export function cleanName(raw: string): string | null {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (s.length < 3 || s.length > 60) return null;
  if (!/^[\p{L}][\p{L}\p{M}'ʻʼ‘’`\- .]*$/u.test(s)) return null;
  if (!/\p{L}.*\p{L}/u.test(s)) return null;
  return s;
}
