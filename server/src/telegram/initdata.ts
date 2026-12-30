import { createHmac } from 'node:crypto';
import { safeEqual } from '../lib/crypto.js';

export type WebAppUser = { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string };

/** Telegram WebApp initData ni server tomonida tekshirish (core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app). */
export function validateInitData(initData: string, botToken: string, maxAgeSec = 24 * 3600, now = Date.now()): WebAppUser | null {
  if (!initData || initData.length > 4096) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = createHmac('sha256', secret).update(check).digest('hex');
  if (!safeEqual(calc, hash)) return null;
  const authDate = Number(p.get('auth_date'));
  if (!Number.isFinite(authDate) || now / 1000 - authDate > maxAgeSec || authDate - now / 1000 > 300) return null;
  try {
    const u = JSON.parse(p.get('user') ?? 'null') as WebAppUser | null;
    if (!u || typeof u.id !== 'number') return null;
    return u;
  } catch {
    return null;
  }
}

/** Testlar uchun: initData yasash. */
export function signInitData(user: WebAppUser, botToken: string, authDate = Math.floor(Date.now() / 1000)): string {
  const p = new URLSearchParams({ auth_date: String(authDate), query_id: 'AAE' + user.id, user: JSON.stringify(user) });
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  p.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
}
