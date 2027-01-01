import type { Ctx } from '../context.js';
import { audit, esc } from '../context.js';
import { one } from '../db.js';
import { cleanName, nicePhone, normPhone } from '../lib/phone.js';
import { contestOpen } from '../settings.js';
import type { TgApi } from '../telegram/api.js';
import type { TgFrom, UserRow } from '../users.js';
import { participantOf, setState, upsertUser } from '../users.js';
import { sendPrizes } from '../prizes.js';
import { markSubs, subsButtons, subsConfigured, subsOk, tgMember } from '../subs.js';
import { askSubsForTicket, promptTicket, sendTicket, trackMsgs } from '../ticket.js';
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

/**
 * K20: qadamma-qadam — har bir bosqichda faqat bitta kerakli tugma ko'rinadi:
 * Qatnashish → ism → telefon → Rasmga olish (Mini App) → Chiptani olish → obuna → Obuna bo'ldim → chipta.
 */
const kb = (btn: Record<string, unknown>) => ({ keyboard: [[btn]], resize_keyboard: true, is_persistent: true });
export const NO_KB = { remove_keyboard: true } as const;
export const joinKeyboard = () => kb({ text: BTN.join, style: 'success' });
const phoneKeyboard = () => kb({ text: BTN.sendPhone, request_contact: true, style: 'success' });
export const ticketKeyboard = () => kb({ text: BTN.getTicket, style: 'success' });
export const subsKeyboard = () => kb({ text: BTN.subscribed, style: 'success' });
/** Chipta berilgandan keyin — tugmalar olib tashlanadi. */
export const mainKeyboard = () => NO_KB;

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
  // K23: mijoz yozgan har bir xabar va botning javoblari chipta berilgach tozalanadi
  const track = (id?: number) => trackMsgs(ctx, m.chat.id, [id]).catch(() => undefined);
  await track(m.message_id);
  const send = async (text: string, markup?: unknown) => {
    const r = await tg.call<{ message_id?: number }>('sendMessage', { chat_id: m.chat.id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}) });
    await track(r?.message_id);
    return r;
  };

  if (user.banned) { await send(T.banned, NO_KB); return; }
  const text = (m.text ?? '').trim();

  if (text.startsWith('/start')) {
    if (user.state === 'await_name' || user.state === 'await_phone') await setState(ctx.db, user.id, user.registered_at ? 'registered' : 'new');
    const name = esc(m.from.first_name || 'do‘st');
    const welcome = s.welcomeText.replaceAll('{name}', name);
    if (s.bannerFileId) {
      await tg.call<{ message_id?: number }>('sendPhoto', { chat_id: m.chat.id, photo: s.bannerFileId, caption: welcome.slice(0, 1024), parse_mode: 'HTML' })
        .then((r) => track(r?.message_id), () => send(welcome));
    } else await send(welcome);
    // K14: botga kirgan har bir mijoz sovg'alarni ko'radi
    await sendPrizes(ctx, tg, m.chat.id, T.prizesHeader, undefined, track).catch(() => undefined);
    await step(ctx, { ...user, state: user.registered_at ? 'registered' : 'new' }, send);
    return;
  }

  // ma'lumot buyruqlari — klaviaturani o'zgartirmaydi
  if (isBtn(text, 'prizes') || text === '/prizes') {
    const shown = await sendPrizes(ctx, tg, m.chat.id, T.prizesHeader, undefined, track).catch(() => false);
    if (!shown) await send(T.noPrizes);
    return;
  }
  if (isBtn(text, 'rules') || text === '/rules') { await send(s.rulesText); return; }
  if (isBtn(text, 'help') || text === '/help') { await send(s.helpText); return; }
  if (isBtn(text, 'socials') || text === '/socials') { await send(subsConfigured(s) ? T.socials : T.noSocials, subsConfigured(s) ? subsButtons(s) : undefined); return; }
  if (isBtn(text, 'profile')) { await showProfile(ctx, user, send); return; }

  if (isBtn(text, 'join') || text === '/join') { await join(ctx, user, send); return; }
  if (isBtn(text, 'getTicket') || isBtn(text, 'mine') || text === '/ticket') { await getTicket(ctx, user, send); return; }
  if (isBtn(text, 'subscribed')) { await confirmSubscribed(ctx, user, send); return; }
  if (isBtn(text, 'cancel')) {
    if (user.state === 'await_name' || user.state === 'await_phone') await setState(ctx.db, user.id, user.registered_at ? 'registered' : 'new');
    await step(ctx, { ...user, state: 'new' }, send);
    return;
  }

  if (user.state === 'await_name') {
    const name = cleanName(text);
    if (!name) { await send(T.badName, NO_KB); return; }
    await setState(ctx.db, user.id, 'await_phone', { full_name: name });
    await send(T.askPhone, phoneKeyboard());
    return;
  }
  if (user.state === 'await_phone') {
    if (!m.contact) { await send(T.phoneOnlyButton, phoneKeyboard()); return; }
    if (m.contact.user_id !== m.from.id) { await send(T.notOwnPhone, phoneKeyboard()); return; }
    const phone = normPhone(m.contact.phone_number);
    const taken = await one(ctx.db, 'SELECT id FROM users WHERE phone = ? AND id <> ?', [phone, user.id]);
    if (taken) { await setState(ctx.db, user.id, 'new'); await send(T.phoneTaken, NO_KB); return; }
    await setState(ctx.db, user.id, 'registered', { phone, registered_at: new Date() });
    await send(T.registered(esc(user.full_name ?? '')), NO_KB);
    await send(T.takePhoto, cameraButton(ctx));
    return;
  }
  // boshqa har qanday xabar — hozirgi qadam eslatiladi
  await step(ctx, user, send);
}

type Send = (text: string, markup?: unknown) => Promise<unknown>;

/** Hozirgi bosqichga mos bitta tugma bilan eslatma. */
async function step(ctx: Ctx, user: UserRow, send: Send): Promise<void> {
  const s = await ctx.settings.get();
  const p = await participantOf(ctx.db, user.id);
  if (p) {
    if (p.status === 'cancelled') { await send(T.revoked(p.code, p.note ?? ''), NO_KB); return; }
    if (!p.ticket_sent_at) { await getTicket(ctx, user, send, true); return; }
    await send(T.already(p.code), NO_KB);
    return;
  }
  const st = contestOpen(s);
  if (st !== 'open') { await send(st === 'paused' ? s.pausedText : s.closedText, NO_KB); return; }
  if (user.state === 'await_name') { await send(T.askName, NO_KB); return; }
  if (user.state === 'await_phone') { await send(T.askPhone, phoneKeyboard()); return; }
  if (user.registered_at && user.phone) { await send(T.takePhoto, cameraButton(ctx)); return; }
  await send(T.pressJoin, joinKeyboard());
}

async function join(ctx: Ctx, user: UserRow, send: Send): Promise<void> {
  const p = await participantOf(ctx.db, user.id);
  if (p) { await step(ctx, user, send); return; }
  const s = await ctx.settings.get();
  const st = contestOpen(s);
  if (st !== 'open') { await send(st === 'paused' ? s.pausedText : s.closedText, NO_KB); return; }
  if (user.registered_at && user.phone) {
    await send(T.photoStep, NO_KB);
    await send(T.takePhoto, cameraButton(ctx));
    return;
  }
  await setState(ctx.db, user.id, 'await_name');
  await send(T.askName, NO_KB);
}

/** «Chiptani olish»: obuna kerak bo'lsa — sahifalar tugmalari; bo'lmasa — chipta. */
async function getTicket(ctx: Ctx, user: UserRow, send: Send, remind = false): Promise<void> {
  const p = await participantOf(ctx.db, user.id);
  if (!p || p.status === 'cancelled') { await step(ctx, user, send); return; }
  if (p.ticket_sent_at) { await send(T.already(p.code), NO_KB); return; }
  if (await needSubs(ctx, user, p)) {
    if (remind) await promptTicket(ctx, user.tg_id);
    else await askSubsForTicket(ctx, user.tg_id);
    return;
  }
  const r = await sendTicket(ctx, p.id);
  if (r === 'pending') await send(T.ticketSoon, NO_KB);
  else if (r === 'already') await send(T.already(p.code), NO_KB);
}

async function confirmSubscribed(ctx: Ctx, user: UserRow, send: Send): Promise<void> {
  const s = await ctx.settings.get();
  const p = await participantOf(ctx.db, user.id);
  if (!p || p.status === 'cancelled' || p.ticket_sent_at) { await step(ctx, user, send); return; }
  if (subsConfigured(s) && (await tgMember(ctx, s, user.tg_id, true)) === false) {
    await send(T.notInChannel(s.subTelegram ?? ''), subsKeyboard());
    return;
  }
  await markSubs(ctx, user.id);
  const r = await sendTicket(ctx, p.id);
  if (r === 'pending') await send(T.ticketSoon, NO_KB);
}

async function showProfile(ctx: Ctx, user: UserRow, send: Send): Promise<void> {
  if (!user.registered_at) { await send(T.notJoined); return; }
  const p = await participantOf(ctx.db, user.id);
  const status = !p ? T.statusPending : p.status === 'cancelled' ? T.statusCancelled : p.ticket_sent_at ? `${T.statusActive} (${p.code})` : T.statusNoTicket;
  await send(T.profile(esc(user.full_name ?? ''), nicePhone(user.phone ?? ''), status));
}

/** Chipta hali berilmagan va obuna shartlari bajarilmagan. */
async function needSubs(ctx: Ctx, user: UserRow, p: ParticipantRow): Promise<boolean> {
  if (p.ticket_sent_at) return false;
  return !(await subsOk(ctx, await ctx.settings.get(), user));
}
