/**
 * K15: ijtimoiy tarmoq obuna shartlari (Telegram kanal, Instagram, YouTube). Manzillar SMY Control'da.
 * Telegram obunasi bot orqali tekshiriladi (bot kanalga admin qilinishi kerak). Instagram va YouTube'ni
 * tekshiradigan ochiq usul yo'q — mijoz «Obuna bo'ldim» ni bosib tasdiqlaydi.
 */
import type { Ctx } from './context.js';
import { run } from './db.js';
import type { PublicSettings } from './settings.js';
import type { UserRow } from './users.js';

export const subsConfigured = (s: PublicSettings): boolean => !!(s.subTelegram || s.subInstagram || s.subYoutube);

const cache = new Map<number, { at: number; ok: boolean | null }>();
const TTL = 60_000;

/** Telegram kanalga obunami: true/false; tekshirib bo'lmasa (bot admin emas) — null. */
export async function tgMember(ctx: Ctx, s: PublicSettings, tgId: number, fresh = false): Promise<boolean | null> {
  if (!s.subTelegram) return true;
  const c = cache.get(tgId);
  if (!fresh && c && Date.now() - c.at < TTL) return c.ok;
  const tg = await ctx.tg();
  let ok: boolean | null = null;
  if (tg) {
    try {
      const m = await tg.call<{ status: string; is_member?: boolean }>('getChatMember', { chat_id: s.subTelegram, user_id: tgId });
      ok = ['creator', 'administrator', 'member'].includes(m.status) || (m.status === 'restricted' && m.is_member === true);
    } catch { ok = null; }
  }
  cache.set(tgId, { at: Date.now(), ok });
  if (cache.size > 20_000) cache.clear();
  return ok;
}

/** Shartlar bajarilganmi. Telegram tekshirib bo'lmasa — to'sib qo'ymaymiz (sozlash xatosi hammani to'xtatmasin). */
export async function subsOk(ctx: Ctx, s: PublicSettings, user: UserRow): Promise<boolean> {
  if (!subsConfigured(s)) return true;
  if (!user.subs_ok_at) return false;
  return (await tgMember(ctx, s, user.tg_id)) !== false;
}

export async function markSubs(ctx: Ctx, userId: number): Promise<void> {
  await run(ctx.db, 'UPDATE users SET subs_ok_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [userId]);
}

/** Havola tugmalari (callback kerak emas — webhook sozlamasi o'zgarmaydi). */
export function subsButtons(s: PublicSettings) {
  const rows: { text: string; url: string; style?: 'primary' | 'danger' | 'success' }[][] = [];
  if (s.subTelegram) rows.push([{ text: '✈️ Telegram kanal', url: `https://t.me/${s.subTelegram.slice(1)}`, style: 'primary' }]);
  if (s.subInstagram) rows.push([{ text: '📸 Instagram', url: s.subInstagram, style: 'success' }]);
  if (s.subYoutube) rows.push([{ text: '▶️ YouTube', url: s.subYoutube, style: 'danger' }]);
  return { inline_keyboard: rows };
}

export type SubLink = { kind: 'telegram' | 'instagram' | 'youtube'; url: string };
/** Mini App uchun havolalar. */
export function subsLinks(s: PublicSettings): SubLink[] {
  const out: SubLink[] = [];
  if (s.subTelegram) out.push({ kind: 'telegram', url: `https://t.me/${s.subTelegram.slice(1)}` });
  if (s.subInstagram) out.push({ kind: 'instagram', url: s.subInstagram });
  if (s.subYoutube) out.push({ kind: 'youtube', url: s.subYoutube });
  return out;
}
