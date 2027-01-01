/** K17: chiptani yuborish — obuna shartlari bajarilgach (yoki shart bo'lmasa, rasm saqlangach). */
import type { Ctx } from './context.js';
import { one, run } from './db.js';
import { mainKeyboard, subsKeyboard } from './bot/handler.js';
import { subsButtons } from './subs.js';
import { T } from './bot/texts.js';
import { fmtTashkent } from './lib/time.js';
import { TgError } from './telegram/api.js';

type Row = { id: number; code: string; created_at: Date; ticket_sent_at: Date | null; tg_id: number; full_name: string | null; file_id: string | null };

export type TicketResult = 'sent' | 'already' | 'pending' | 'none';

/**
 * Chipta rasmini yasab, ishtirokchiga yuboradi. `photo` — rasm (bo'lmasa saqlangan rasm Telegramdan olinadi).
 * 'pending' — rasm hali navbatda (saqlangach navbat o'zi yuboradi).
 */
export async function sendTicket(ctx: Ctx, participantId: number, photo: Buffer | null = null): Promise<TicketResult> {
  const tg = await ctx.tg();
  if (!tg) return 'none';
  const p = await one<Row>(ctx.db,
    `SELECT p.id, p.code, p.created_at, p.ticket_sent_at, u.tg_id, u.full_name, ph.telegram_file_id AS file_id
     FROM participants p JOIN users u ON u.id = p.user_id LEFT JOIN photos ph ON ph.participant_id = p.id
     WHERE p.id = ? AND p.status <> 'cancelled'`, [participantId]);
  if (!p) return 'none';
  if (p.ticket_sent_at) return 'already';
  if (!photo && !p.file_id) return 'pending';
  // ikki marta yuborilmasin (bot tugmasi va navbat bir vaqtda)
  const lock = await run(ctx.db, 'UPDATE participants SET ticket_sent_at = UTC_TIMESTAMP(3) WHERE id = ? AND ticket_sent_at IS NULL', [p.id]);
  if (lock.affectedRows !== 1) return 'already';
  try {
    let img = photo;
    if (!img && p.file_id) img = await tg.download(p.file_id).then((r) => r.data).catch(() => null);
    const s = await ctx.settings.get();
    const jpeg = await ctx.ticket.make({ code: p.code, name: p.full_name ?? '', when: fmtTashkent(new Date(p.created_at)).replace(' ', '  |  '), title: s.contestTitle, photo: img });
    await tg.sendPhotoFile(p.tg_id, jpeg, T.accepted(p.code, s.successText), { reply_markup: mainKeyboard() });
    return 'sent';
  } catch (e) {
    if (e instanceof TgError && e.code === 403) { await run(ctx.db, 'UPDATE users SET bot_blocked = 1 WHERE tg_id = ?', [p.tg_id]); return 'none'; }
    await run(ctx.db, 'UPDATE participants SET ticket_sent_at = NULL WHERE id = ?', [p.id]);
    throw e;
  }
}

/** Rasm saqlangach, obuna bo'lmagan ishtirokchiga — chipta uchun obuna tugmalari. */
export async function askSubsForTicket(ctx: Ctx, tgId: number): Promise<void> {
  const tg = await ctx.tg();
  if (!tg) return;
  const s = await ctx.settings.get();
  await tg.call('sendMessage', { chat_id: tgId, text: `${T.subsForTicket}\n\n${s.subText}`, parse_mode: 'HTML', reply_markup: subsButtons(s) });
  await tg.call('sendMessage', { chat_id: tgId, text: T.subsHint, reply_markup: subsKeyboard() });
}
