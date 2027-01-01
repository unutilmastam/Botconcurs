import { readFile, unlink } from 'node:fs/promises';
import { Jimp } from 'jimp';
import type { Ctx } from './context.js';
import { all, one, run } from './db.js';
import { fmtTashkent } from './lib/time.js';
import { TgError } from './telegram/api.js';
import { T } from './bot/texts.js';
import { mainKeyboard } from './bot/handler.js';
import { subsOk } from './subs.js';
import { askSubsForTicket, sendTicket } from './ticket.js';
import type { UserRow } from './users.js';

/**
 * Navbat: rasmga belgi qo'yish → Telegram saqlash kanaliga yuborish → file_id/message_id ni yozish →
 * ishtirokchiga xabar → vaqtinchalik faylni o'chirish. Telegram bitta kanalga daqiqasiga ~20 xabar
 * qabul qiladi, shuning uchun har kanal uchun chegara bor va bir nechta kanal navbat bilan ishlatiladi.
 */
const PER_CHANNEL_PER_MIN = 18;
const MAX_ATTEMPTS = 12;
const sentLog = new Map<string, number[]>();

function channelFree(id: string, now: number): boolean {
  const xs = (sentLog.get(id) ?? []).filter((t) => now - t < 60_000);
  sentLog.set(id, xs);
  return xs.length < PER_CHANNEL_PER_MIN;
}
function pickChannel(channels: string[], now: number): string | null {
  const free = channels.filter((c) => channelFree(c, now));
  if (!free.length) return null;
  return free.sort((a, b) => (sentLog.get(a)?.length ?? 0) - (sentLog.get(b)?.length ?? 0))[0]!;
}

type PhotoJob = { id: number; participant_id: number; tmp_path: string | null; attempts: number; code: string; created_at: Date; tg_id: number; telegram_file_id: string | null; status: string };

export async function processPhotos(ctx: Ctx, limit = 5): Promise<number> {
  const tg = await ctx.tg();
  if (!tg) return 0;
  const s = await ctx.settings.get();
  const jobs = await all<PhotoJob>(ctx.db,
    `SELECT ph.id, ph.participant_id, ph.tmp_path, ph.attempts, ph.telegram_file_id, ph.status, p.code, p.created_at, u.tg_id
     FROM photos ph JOIN participants p ON p.id = ph.participant_id JOIN users u ON u.id = p.user_id
     WHERE ((ph.status = 'queued') OR (ph.status = 'stored' AND ph.user_notified = 0)) AND ph.next_try_at <= UTC_TIMESTAMP(3)
     ORDER BY ph.id LIMIT ?`, [limit]);
  let done = 0;
  for (const j of jobs) {
    // band qilish (bir nechta jarayon bo'lsa ham bitta ishlaydi)
    const lease = await run(ctx.db, 'UPDATE photos SET next_try_at = UTC_TIMESTAMP(3) + INTERVAL 3 MINUTE WHERE id = ? AND next_try_at <= UTC_TIMESTAMP(3)', [j.id]);
    if (lease.affectedRows !== 1) continue;
    try {
      let raw: Buffer | null = null;
      if (j.status === 'queued') {
        if (!s.storageChannels.length) { await delay(ctx, j.id, 60, 'Saqlash kanali sozlanmagan'); continue; }
        const ch = pickChannel(s.storageChannels, Date.now());
        if (!ch) { await delay(ctx, j.id, 15, null); continue; }
        if (!j.tmp_path) throw new Error('vaqtinchalik fayl yo‘q');
        raw = await readFile(j.tmp_path);
        const img = await Jimp.read(raw);
        const marked = await ctx.wm.apply(img, j.code, fmtTashkent(new Date(j.created_at)));
        sentLog.get(ch)!.push(Date.now());
        const msg = await tg.sendPhotoFile(ch, marked.jpeg, `<b>${j.code}</b>\n${fmtTashkent(new Date(j.created_at))}`);
        const best = msg.photo?.[msg.photo.length - 1];
        if (!best) throw new Error('Telegram rasm qaytarmadi');
        const fileId = best.file_id;
        await run(ctx.db,
          `UPDATE photos SET status = 'stored', storage_channel_id = ?, telegram_file_id = ?, telegram_message_id = ?, stored_at = UTC_TIMESTAMP(3),
             tmp_path = NULL, last_error = NULL, next_try_at = UTC_TIMESTAMP(3) WHERE id = ?`,
          [String(msg.chat.id), fileId, msg.message_id, j.id]);
        await unlink(j.tmp_path).catch(() => undefined);
      }
      // K17: obuna shartlari bajarilgan bo'lsa — chipta; aks holda chipta uchun obuna tugmalari
      try {
        const user = await one<UserRow>(ctx.db, 'SELECT * FROM users WHERE tg_id = ?', [j.tg_id]);
        if (user && (await subsOk(ctx, s, user))) await sendTicket(ctx, j.participant_id, raw);
        else await askSubsForTicket(ctx, j.tg_id);
      } catch (e) {
        if (!(e instanceof TgError && (e.code === 403 || e.code === 400))) throw e;
        if (e.code === 403) await run(ctx.db, 'UPDATE users SET bot_blocked = 1 WHERE tg_id = ?', [j.tg_id]);
      }
      await run(ctx.db, 'UPDATE photos SET user_notified = 1 WHERE id = ?', [j.id]);
      done++;
    } catch (e) {
      const attempts = j.attempts + 1;
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 290);
      if (e instanceof TgError && e.retryAfter) { await delay(ctx, j.id, e.retryAfter + 1, msg); continue; }
      const failed = j.status === 'queued' && attempts >= MAX_ATTEMPTS;
      await run(ctx.db, `UPDATE photos SET attempts = ?, last_error = ?, status = IF(?, 'failed', status),
        next_try_at = UTC_TIMESTAMP(3) + INTERVAL ? SECOND WHERE id = ?`, [attempts, msg, failed, Math.min(1800, 15 * 2 ** attempts), j.id]);
      ctx.log.warn({ photo: j.id, err: msg }, 'rasm navbati: xato');
    }
  }
  return done;
}

async function delay(ctx: Ctx, id: number, sec: number, err: string | null): Promise<void> {
  await run(ctx.db, 'UPDATE photos SET next_try_at = UTC_TIMESTAMP(3) + INTERVAL ? SECOND, last_error = COALESCE(?, last_error) WHERE id = ?', [sec, err, id]);
}

/** E'lonlar: har urinishda 25 tadan, Telegram umumiy chegarasi (~30/s) dan past. */
export async function processBroadcasts(ctx: Ctx): Promise<number> {
  const tg = await ctx.tg();
  if (!tg) return 0;
  const b = await one<{ id: number; audience: string; text: string; cursor_user_id: number }>(ctx.db,
    "SELECT id, audience, text, cursor_user_id FROM broadcasts WHERE status = 'running' AND next_try_at <= UTC_TIMESTAMP(3) ORDER BY id LIMIT 1");
  if (!b) return 0;
  const lease = await run(ctx.db, "UPDATE broadcasts SET next_try_at = UTC_TIMESTAMP(3) + INTERVAL 2 MINUTE WHERE id = ? AND next_try_at <= UTC_TIMESTAMP(3)", [b.id]);
  if (lease.affectedRows !== 1) return 0;
  const users = await all<{ id: number; tg_id: number }>(ctx.db, `SELECT u.id, u.tg_id FROM users u ${audienceSql(b.audience)} AND u.id > ? ORDER BY u.id LIMIT 25`, [b.cursor_user_id]);
  if (!users.length) {
    await run(ctx.db, "UPDATE broadcasts SET status = 'done', finished_at = UTC_TIMESTAMP(3) WHERE id = ?", [b.id]);
    return 0;
  }
  let sent = 0, failed = 0, cursor = b.cursor_user_id, wait = 1;
  for (const u of users) {
    try {
      await tg.call('sendMessage', { chat_id: u.tg_id, text: b.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      sent++;
    } catch (e) {
      if (e instanceof TgError && e.retryAfter) { wait = e.retryAfter + 1; break; }
      failed++;
      if (e instanceof TgError && e.code === 403) await run(ctx.db, 'UPDATE users SET bot_blocked = 1 WHERE id = ?', [u.id]);
    }
    cursor = u.id;
    await new Promise((r) => setTimeout(r, 40));
  }
  await run(ctx.db, 'UPDATE broadcasts SET sent = sent + ?, failed = failed + ?, cursor_user_id = ?, next_try_at = UTC_TIMESTAMP(3) + INTERVAL ? SECOND WHERE id = ?',
    [sent, failed, cursor, wait, b.id]);
  return sent;
}

export function audienceSql(a: string): string {
  if (a === 'participants') return "JOIN participants p ON p.user_id = u.id AND p.status <> 'cancelled' WHERE u.bot_blocked = 0";
  if (a === 'registered') return 'WHERE u.registered_at IS NOT NULL AND u.bot_blocked = 0';
  return 'WHERE u.bot_blocked = 0';
}

/** Eskirgan vaqtinchalik ma'lumotlarni tozalash. */
export async function housekeeping(ctx: Ctx): Promise<void> {
  await run(ctx.db, 'DELETE FROM capture_tokens WHERE expires_at < UTC_TIMESTAMP(3) - INTERVAL 1 DAY');
}
