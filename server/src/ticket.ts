/** K17: chiptani yuborish — obuna shartlari bajarilgach (yoki shart bo'lmasa, rasm saqlangach). */
import type { Ctx } from './context.js';
import { one, run } from './db.js';
import { NO_KB, subsKeyboard, ticketKeyboard } from './bot/handler.js';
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
    await tg.sendPhotoFile(p.tg_id, jpeg, T.accepted(p.code, s.successText), { reply_markup: NO_KB });
    await clearSubsPrompt(ctx, p.tg_id);
    await clearChat(ctx, p.tg_id).catch(() => undefined);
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
  await clearSubsPrompt(ctx, tgId, true);
  const a = await tg.call<{ message_id: number }>('sendMessage', { chat_id: tgId, text: `${T.subsForTicket}\n\n${s.subText}`, parse_mode: 'HTML', reply_markup: subsButtons(s) });
  const b = await tg.call<{ message_id: number }>('sendMessage', { chat_id: tgId, text: T.subsHint, reply_markup: subsKeyboard() });
  await addPromptIds(ctx, tgId, [a.message_id, b.message_id]);
  await trackMsgs(ctx, tgId, [a.message_id, b.message_id]);
}

/** K20: rasm saqlangach — faqat bitta «🎫 Chiptani olish» tugmasi. */
export async function promptTicket(ctx: Ctx, tgId: number): Promise<void> {
  const tg = await ctx.tg();
  if (!tg) return;
  await clearSubsPrompt(ctx, tgId);
  const a = await tg.call<{ message_id: number }>('sendMessage', { chat_id: tgId, text: T.ticketStep, parse_mode: 'HTML', reply_markup: ticketKeyboard() });
  await addPromptIds(ctx, tgId, [a.message_id]);
  await trackMsgs(ctx, tgId, [a.message_id]);
}

async function addPromptIds(ctx: Ctx, tgId: number, ids: number[]): Promise<void> {
  const u = await one<{ subs_msg_ids: string | null }>(ctx.db, 'SELECT subs_msg_ids FROM users WHERE tg_id = ?', [tgId]);
  const all = [...(u?.subs_msg_ids ? u.subs_msg_ids.split(',') : []), ...ids.map(String)].slice(-6).join(',');
  await run(ctx.db, 'UPDATE users SET subs_msg_ids = ? WHERE tg_id = ?', [all, tgId]);
}

/** K19: obuna tasdiqlangach — obuna tugmalari bo'lgan xabarlar o'chiriladi. */
export async function clearSubsPrompt(ctx: Ctx, tgId: number, keepTicketPrompt = false): Promise<void> {
  if (keepTicketPrompt) return; // «Chiptani olish» xabari qoladi, yangi tugmalar qo'shiladi
  const u = await one<{ subs_msg_ids: string | null }>(ctx.db, 'SELECT subs_msg_ids FROM users WHERE tg_id = ?', [tgId]);
  if (!u?.subs_msg_ids) return;
  await run(ctx.db, 'UPDATE users SET subs_msg_ids = NULL WHERE tg_id = ?', [tgId]);
  const tg = await ctx.tg();
  if (!tg) return;
  for (const id of u.subs_msg_ids.split(',').map(Number).filter(Boolean)) {
    await tg.call('deleteMessage', { chat_id: tgId, message_id: id }).catch(() => undefined);
  }
}

/**
 * K23: chipta berilguncha suhbatdagi barcha yozuvlar (bot xabarlari va mijoz yozganlari) eslab qolinadi.
 * Sovg'a rasmlari va chipta rasmi bu ro'yxatga kirmaydi — ular suhbatda qoladi.
 */
export async function trackMsgs(ctx: Ctx, tgId: number, ids: (number | undefined | null)[]): Promise<void> {
  const add = ids.filter((x): x is number => typeof x === 'number' && x > 0);
  if (!add.length) return;
  const u = await one<{ chat_msg_ids: string | null; ticket: Date | null }>(ctx.db,
    `SELECT u.chat_msg_ids, p.ticket_sent_at AS ticket FROM users u LEFT JOIN participants p ON p.user_id = u.id AND p.status <> 'cancelled' WHERE u.tg_id = ? LIMIT 1`, [tgId]);
  if (!u || u.ticket) return; // chipta berilgandan keyin kuzatilmaydi
  const all = [...(u.chat_msg_ids ? u.chat_msg_ids.split(',') : []), ...add.map(String)].slice(-300).join(',');
  await run(ctx.db, 'UPDATE users SET chat_msg_ids = ? WHERE tg_id = ?', [all, tgId]);
}

/** K23: chipta berilgach — eslab qolingan barcha yozuvlar o'chiriladi (sovg'a rasmlari va chipta qoladi). */
export async function clearChat(ctx: Ctx, tgId: number): Promise<void> {
  const u = await one<{ chat_msg_ids: string | null }>(ctx.db, 'SELECT chat_msg_ids FROM users WHERE tg_id = ?', [tgId]);
  if (!u?.chat_msg_ids) return;
  await run(ctx.db, 'UPDATE users SET chat_msg_ids = NULL WHERE tg_id = ?', [tgId]);
  const tg = await ctx.tg();
  if (!tg) return;
  const ids = [...new Set(u.chat_msg_ids.split(',').map(Number).filter((x) => x > 0))];
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const ok = await tg.call('deleteMessages', { chat_id: tgId, message_ids: part }).then(() => true, () => false);
    if (!ok) for (const id of part) await tg.call('deleteMessage', { chat_id: tgId, message_id: id }).catch(() => undefined);
  }
}
