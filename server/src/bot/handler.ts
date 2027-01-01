import type { Ctx } from '../context.js';
import { audit, esc } from '../context.js';
import { one } from '../db.js';
import { cleanName, nicePhone, normPhone } from '../lib/phone.js';
import { fmtDate } from '../lib/time.js';
import { contestOpen } from '../settings.js';
import type { TgApi } from '../telegram/api.js';
import type { TgFrom, UserRow } from '../users.js';
import { participantOf, setState, upsertUser } from '../users.js';
import { sendPrizes } from '../prizes.js';
import { markSubs, subsButtons, subsConfigured, subsOk, tgMember } from '../subs.js';
import { askSubsForTicket, sendTicket } from '../ticket.js';
import type { ParticipantRow } from '../users.js';
import { BTN, T, isBtn } from './texts.js';

type Msg = {
  message_id: number;
  from?: TgFrom & { is_bot?: boolean };
  chat: { id: number; type: string };
  text?: string;
  contact?: { phone_number: string; user_id?: number; first_name?: string };
};
export type Update = {
  update_id: number;
  message?: Msg;
  my_chat_member?: { chat: { id: number; type: string; title?: string }; from: TgFrom; new_chat_member: { status: string } };
};

/** K19: ixcham (resize_keyboard), rangli, belgili asosiy menyu — 3 qator. */
export function mainKeyboard() {
  return {
    keyboard: [
      [{ text: BTN.join, style: 'success' }],
      [{ text: BTN.prizes, style: 'primary' }, { text: BTN.mine, style: 'success' }, { text: BTN.socials, style: 'primary' }],
      [{ text: BTN.profile }, { text: BTN.rules }, { text: BTN.help }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}
const phoneKeyboard = () => ({
  keyboard: [[{ text: BTN.sendPhone, request_contact: true, style: 'success' }], [{ text: BTN.cancel, style: 'danger' }]],
  resize_keyboard: true,
  one_time_keyboard: false,
});
const nameKeyboard = () => ({ keyboard: [[{ text: BTN.cancel, style: 'danger' }]], resize_keyboard: true });
export const subsKeyboard = () => ({
  keyboard: [[{ text: BTN.subscribed, style: 'success' }], [{ text: BTN.cancel, style: 'danger' }]],
  resize_keyboard: true,
});

export function cameraButton(ctx: Ctx) {
  return { inline_keyboard: [[{ text: BTN.camera, style: 'success', web_app: { url: `${ctx.cfg.PUBLIC_URL}/app/` } }]] };
}

/** Bitta Telegram yangilanishini qayta ishlaydi. */
export async function handleUpdate(ctx: Ctx, tg: TgApi, u: Update): Promise<void> {
  // Botni kanalga admin qilishganda: saqlash kanali hali yo'q bo'lsa — o'zi ulanadi (ID qidirish shart emas)
  if (u.my_chat_member && u.my_chat_member.chat.type === 'channel') {
    const { chat, new_chat_member: st } = u.my_chat_member;
    if (st.status !== 'administrator') return;
    const s = await ctx.settings.get();
    const id = String(chat.id);
    if (s.storageChannels.length === 0) {
      await ctx.settings.update({ storageChannels: [id] });
      await audit(ctx, 'Telegram', 'storage.auto', id, { title: chat.title ?? null });
    }
    return;
  }
  if (u.my_chat_member && u.my_chat_member.chat.type === 'private') {
    const blocked = ['kicked', 'left'].includes(u.my_chat_member.new_chat_member.status) ? 1 : 0;
    await ctx.db.query('UPDATE users SET bot_blocked = ?, updated_at = UTC_TIMESTAMP(3) WHERE tg_id = ?', [blocked, u.my_chat_member.from.id]);
    return;
  }
  const m = u.message;
  if (!m || !m.from || m.from.is_bot || m.chat.type !== 'private') return;
  const user = await upsertUser(ctx.db, m.from);
  const s = await ctx.settings.get();
  const send = (text: string, markup?: unknown) =>
    tg.call('sendMessage', { chat_id: m.chat.id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}) });
  const text = (m.text ?? '').trim();

  if (user.banned) { await send(T.banned, mainKeyboard()); return; }

  if (text.startsWith('/start')) {
    if (user.state === 'await_name' || user.state === 'await_phone') await setState(ctx.db, user.id, user.registered_at ? 'registered' : 'new');
    const name = esc(m.from.first_name || 'do‘st');
    const welcome = s.welcomeText.replaceAll('{name}', name);
    if (s.bannerFileId) {
      await tg.call('sendPhoto', { chat_id: m.chat.id, photo: s.bannerFileId, caption: welcome.slice(0, 1024), parse_mode: 'HTML', reply_markup: mainKeyboard() })
        .catch(() => send(welcome, mainKeyboard()));
    } else await send(welcome, mainKeyboard());
    // K14: botga kirgan har bir mijoz sovg'alarni ko'radi
    await sendPrizes(ctx, tg, m.chat.id, T.prizesHeader).catch(() => undefined);
    // B123/K18: sahifalarimiz — Telegram, Instagram, YouTube tugmalari
    if (subsConfigured(s)) await send(T.socials, subsButtons(s)).catch(() => undefined);
    return;
  }
  if (isBtn(text, 'cancel')) {
    await setState(ctx.db, user.id, user.registered_at ? 'registered' : 'new');
    await send(T.cancelled, mainKeyboard());
    return;
  }
  if (isBtn(text, 'prizes') || text === '/prizes') {
    const shown = await sendPrizes(ctx, tg, m.chat.id, T.prizesHeader, mainKeyboard()).catch(() => false);
    if (!shown) await send(T.noPrizes, mainKeyboard());
    return;
  }
  if (isBtn(text, 'rules') || text === '/rules') { await send(s.rulesText, mainKeyboard()); return; }
  if (isBtn(text, 'help') || text === '/help') { await send(s.helpText, mainKeyboard()); return; }
  if (isBtn(text, 'profile')) { await showProfile(ctx, user, send); return; }
  if (isBtn(text, 'mine')) { await showMine(ctx, user, send); return; }
  if (isBtn(text, 'join') || text === '/join') { await join(ctx, user, send); return; }
  if (isBtn(text, 'socials') || text === '/socials') {
    await send(subsConfigured(s) ? T.socials : T.noSocials, subsConfigured(s) ? subsButtons(s) : mainKeyboard());
    return;
  }
  if (isBtn(text, 'subscribed')) {
    // K17: obuna — rasm yuborilgandan keyin; tasdiqlansa chipta beriladi
    if (subsConfigured(s) && (await tgMember(ctx, s, user.tg_id, true)) === false) {
      await send(T.notInChannel(s.subTelegram ?? ''), subsKeyboard());
      return;
    }
    await markSubs(ctx, user.id);
    const p = await participantOf(ctx.db, user.id);
    if (!p || p.status === 'cancelled') { await send(T.subsThanks, mainKeyboard()); await join(ctx, user, send); return; }
    const r = await sendTicket(ctx, p.id);
    if (r === 'sent') return;
    if (r === 'pending') { await send(T.ticketSoon, mainKeyboard()); return; }
    await showMine(ctx, user, send);
    return;
  }

  if (user.state === 'await_name') {
    const name = cleanName(text);
    if (!name) { await send(T.badName, nameKeyboard()); return; }
    await setState(ctx.db, user.id, 'await_phone', { full_name: name });
    await send(T.askPhone, phoneKeyboard());
    return;
  }
  if (user.state === 'await_phone') {
    if (!m.contact) { await send(T.phoneOnlyButton, phoneKeyboard()); return; }
    if (m.contact.user_id !== m.from.id) { await send(T.notOwnPhone, phoneKeyboard()); return; }
    const phone = normPhone(m.contact.phone_number);
    const taken = await one<{ id: number }>(ctx.db, 'SELECT id FROM users WHERE phone = ? AND id <> ? AND registered_at IS NOT NULL LIMIT 1', [phone, user.id]);
    if (taken) { await setState(ctx.db, user.id, 'new'); await send(T.phoneTaken, mainKeyboard()); return; }
    await setState(ctx.db, user.id, 'registered', { phone, registered_at: new Date() });
    await send(T.registered(esc(user.full_name ?? '')), mainKeyboard());
    await send(T.takePhoto, cameraButton(ctx));
    return;
  }
  await send(T.unknown, mainKeyboard());
}

type Send = (text: string, markup?: unknown) => Promise<unknown>;

async function join(ctx: Ctx, user: UserRow, send: Send): Promise<void> {
  const p = await participantOf(ctx.db, user.id);
  if (p && p.status !== 'cancelled' && (await needSubs(ctx, user, p))) { await askSubsForTicket(ctx, user.tg_id); return; }
  if (p && p.status !== 'cancelled') { await send(T.already(p.code), mainKeyboard()); return; }
  if (p) { await send(T.revoked(p.code, p.note ?? ''), mainKeyboard()); return; }
  const s = await ctx.settings.get();
  const st = contestOpen(s);
  if (st !== 'open') { await send(st === 'paused' ? s.pausedText : s.closedText, mainKeyboard()); return; }
  if (user.registered_at && user.phone) { await send(T.takePhoto, cameraButton(ctx)); return; }
  await setState(ctx.db, user.id, 'await_name');
  await send(T.askName, nameKeyboard());
}

async function showProfile(ctx: Ctx, user: UserRow, send: Send): Promise<void> {
  if (!user.registered_at) { await send(T.notJoined, mainKeyboard()); return; }
  const p = await participantOf(ctx.db, user.id);
  const status = !p ? T.statusPending : p.status === 'cancelled' ? T.statusCancelled : `${T.statusActive} (${p.code})`;
  await send(T.profile(esc(user.full_name ?? ''), nicePhone(user.phone ?? ''), status), mainKeyboard());
}

async function showMine(ctx: Ctx, user: UserRow, send: Send): Promise<void> {
  const p = await participantOf(ctx.db, user.id);
  if (!p) {
    if (user.registered_at) await send(T.takePhoto, cameraButton(ctx));
    else await send(T.notJoined, mainKeyboard());
    return;
  }
  // K19: rasm yuborilgan, lekin obuna bo'lmagan — chipta uchun obuna tugmalari
  if (p.status !== 'cancelled' && (await needSubs(ctx, user, p))) { await askSubsForTicket(ctx, user.tg_id); return; }
  const status = p.status === 'cancelled' ? T.statusCancelled : T.statusActive;
  await send(T.mine(p.code, fmtDate(new Date(p.created_at)), status) + (p.status === 'cancelled' ? '' : `\n\n${T.winnerNote}`), mainKeyboard());
}

/** Chipta hali berilmagan va obuna shartlari bajarilmagan. */
async function needSubs(ctx: Ctx, user: UserRow, p: ParticipantRow): Promise<boolean> {
  if (p.ticket_sent_at) return false;
  return !(await subsOk(ctx, await ctx.settings.get(), user));
}
