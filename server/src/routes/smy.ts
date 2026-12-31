import { randomInt } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteShorthandOptions } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { cameraButton } from '../bot/handler.js';
import { T } from '../bot/texts.js';
import type { Ctx } from '../context.js';
import { audit } from '../context.js';
import { all, one, run, tx } from '../db.js';
import { hmacHex, safeEqual, sha256 } from '../lib/crypto.js';
import { nicePhone } from '../lib/phone.js';
import { fmtTashkent } from '../lib/time.js';
import { checkProduct, DEFAULT_AI_MODEL } from '../image/product.js';
import { contestOpen, publicSettingsSchema } from '../settings.js';
import { TgApi, TgError } from '../telegram/api.js';
import { audienceSql } from '../worker.js';

/**
 * SMY Control "Konkurs" oynasi uchun boshqaruv API (`/smy/v1/*`). Foydalanuvchi sessiyasi yo'q:
 * har so'rovni SMY serveri umumiy kalit bilan imzolaydi.
 *   X-Smy-Time: unix ms; X-Smy-Actor: SMY foydalanuvchisi;
 *   X-Smy-Signature: hex(HMAC-SHA256(SMY_KEY, `${time}.${METHOD}.${url}.${actor}.${sha256(body)}`))
 */
export const SMY_PREFIX = '/smy/v1';
const MAX_SKEW = 5 * 60_000;
const seenSigs = new Map<string, number>();

export function smySignature(key: string, time: string, method: string, url: string, actor: string, body: string): string {
  return hmacHex(key, `${time}.${method.toUpperCase()}.${url}.${actor}.${sha256(body)}`);
}

declare module 'fastify' { interface FastifyRequest { rawBody?: string; smyActor?: string } }

export function smyRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.register(async (r) => {
    r.addHook('onRequest', async (req, reply) => {
      void reply.header('cache-control', 'no-store');
    });
    r.addHook('preHandler', async (req, reply) => {
      const time = req.headers['x-smy-time'];
      const sig = req.headers['x-smy-signature'];
      const actor = typeof req.headers['x-smy-actor'] === 'string' ? decodeURIComponent(req.headers['x-smy-actor']).slice(0, 80) : '';
      const denied = () => reply.code(401).send({ error: 'unauthorized' });
      if (typeof time !== 'string' || !/^\d{13}$/.test(time) || typeof sig !== 'string' || !/^[0-9a-f]{64}$/.test(sig)) return denied();
      if (Math.abs(Date.now() - Number(time)) > MAX_SKEW) return reply.code(401).send({ error: 'clock', serverTime: new Date().toISOString() });
      const rawActor = typeof req.headers['x-smy-actor'] === 'string' ? req.headers['x-smy-actor'] : '';
      const expected = smySignature(ctx.cfg.SMY_KEY, time, req.method, req.url, rawActor, req.rawBody ?? '');
      if (!safeEqual(expected, sig)) return denied();
      if (seenSigs.has(sig)) return denied();
      const now = Date.now();
      seenSigs.set(sig, now);
      if (seenSigs.size > 2000) for (const [k, t] of seenSigs) if (now - t > MAX_SKEW) seenSigs.delete(k);
      req.smyActor = actor || 'SMY';
    });
    register(r, ctx, () => ({}), true);
    panelUserRoutes(r, ctx);
  }, { prefix: SMY_PREFIX });
}

const n = (v: unknown): number => Number(v ?? 0);
const bad = (reply: FastifyReply, error: string, status = 400) => reply.code(status).send({ error });

/** Panel ruxsatlari: SMY Control har bir hisob uchun yoqadi/o'chiradi. Ko'rish — doim bor. */
export const PERMS = ['moderate', 'export', 'draw', 'broadcast'] as const;
export type Perm = 'view' | (typeof PERMS)[number];
export type Need = (perm: Perm) => RouteShorthandOptions;

/**
 * Umumiy endpointlar. SMY (`full`) — hammasi; zavod paneli — faqat ko'rish va ruxsat berilganlari
 * (sozlamalar, bot, jurnal, hisoblar faqat SMY'da).
 */
export function register(r: FastifyInstance, ctx: Ctx, need: Need, full: boolean): void {
  /** Umumiy holat: raqamlar, bot, navbat, kunlik grafik. */
  r.get('/status', need('view'), async () => {
    const s = await ctx.settings.get();
    const sec = await ctx.settings.secrets();
    const c = await one(ctx.db, `SELECT
      (SELECT COUNT(*) FROM users) AS users,
      (SELECT COUNT(*) FROM users WHERE registered_at IS NOT NULL) AS registered,
      (SELECT COUNT(*) FROM users WHERE bot_blocked = 1) AS blocked,
      (SELECT COUNT(*) FROM participants WHERE status = 'active') AS active,
      (SELECT COUNT(*) FROM participants WHERE status = 'suspicious') AS suspicious,
      (SELECT COUNT(*) FROM participants WHERE status = 'cancelled') AS cancelled,
      (SELECT COUNT(*) FROM participants WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY) AS last24h,
      (SELECT COUNT(*) FROM photos WHERE status = 'queued') AS queued,
      (SELECT COUNT(*) FROM photos WHERE status = 'failed') AS failed,
      (SELECT COUNT(*) FROM photo_rejections WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY) AS rejected24h`);
    const days = await all<{ d: string; n: number }>(ctx.db,
      `SELECT DATE_FORMAT(created_at + INTERVAL 5 HOUR, '%Y-%m-%d') AS d, COUNT(*) AS n FROM participants
       WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 14 DAY GROUP BY d ORDER BY d`);
    return {
      serverTime: new Date().toISOString(),
      version: ctx.cfg.APP_VERSION,
      contest: contestOpen(s),
      title: s.contestTitle,
      bot: { connected: !!sec.botToken, username: sec.botUsername },
      storageChannels: s.storageChannels.length,
      counts: Object.fromEntries(Object.entries(c ?? {}).map(([k, v]) => [k, n(v)])),
      days: days.map((x) => ({ date: x.d, count: n(x.n) })),
    };
  });

  /** Ishtirokchilar ro'yxati (qidiruv: raqam, ism, telefon, @username). */
  r.get('/participants', need('view'), async (req) => {
    const q = z.object({
      q: z.string().max(60).optional(),
      status: z.enum(['active', 'suspicious', 'cancelled', 'all']).default('all'),
      page: z.coerce.number().int().min(1).max(10000).default(1),
      size: z.coerce.number().int().min(5).max(100).default(30),
    }).parse(req.query);
    const where: string[] = ['1=1'];
    const params: unknown[] = [];
    if (q.status !== 'all') { where.push('p.status = ?'); params.push(q.status); }
    if (q.q) {
      const t = q.q.trim();
      const digits = t.replace(/\D/g, '');
      const num = /^(barff-)?\d{1,6}$/i.test(t) ? Number(t.replace(/\D/g, '')) : null;
      const ors = ['u.full_name LIKE ?', 'u.username LIKE ?'];
      params.push(`%${t}%`, `%${t.replace(/^@/, '')}%`);
      if (num) { ors.push('p.seq = ?'); params.push(num); }
      if (digits.length >= 5) { ors.push('u.phone LIKE ?'); params.push(`%${digits}%`); }
      where.push(`(${ors.join(' OR ')})`);
    }
    const base = `FROM participants p JOIN users u ON u.id = p.user_id LEFT JOIN photos ph ON ph.participant_id = p.id WHERE ${where.join(' AND ')}`;
    const total = n((await one(ctx.db, `SELECT COUNT(*) AS n ${base}`, params))?.n);
    const rows = await all(ctx.db,
      `SELECT p.id, p.code, p.seq, p.status, p.screen_score, p.ai_verdict, p.ai_confidence, p.ai_reason, p.note, p.created_at, u.tg_id, u.username, u.full_name, u.phone, u.bot_blocked,
        ph.id AS photo_id, ph.status AS photo_status ${base} ORDER BY p.seq DESC LIMIT ? OFFSET ?`,
      [...params, q.size, (q.page - 1) * q.size]);
    return { total, page: q.page, size: q.size, items: rows.map(row) };
  });

  r.get('/participants/:id', need('view'), async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const p = await one(ctx.db,
      `SELECT p.id, p.code, p.seq, p.status, p.screen_score, p.ai_verdict, p.ai_confidence, p.ai_reason, p.note, p.created_at, u.tg_id, u.username, u.full_name, u.phone, u.bot_blocked,
        u.registered_at, ph.id AS photo_id, ph.status AS photo_status, ph.width, ph.height, ph.bytes, ph.attempts, ph.last_error, ph.stored_at
       FROM participants p JOIN users u ON u.id = p.user_id LEFT JOIN photos ph ON ph.participant_id = p.id WHERE p.id = ?`, [id]);
    if (!p) return bad(reply, 'not_found', 404);
    return { ...row(p), registeredAt: p.registered_at, photo: p.photo_id ? {
      status: p.photo_status, width: n(p.width), height: n(p.height), bytes: n(p.bytes), attempts: n(p.attempts), lastError: p.last_error, storedAt: p.stored_at,
    } : null };
  });

  /** Holat: tasdiqlash (active), shubhali, bekor qilish. Ixtiyoriy — ishtirokchiga xabar. */
  r.post('/participants/:id/status', need('moderate'), async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ status: z.enum(['active', 'suspicious', 'cancelled']), note: z.string().trim().max(250).default(''), notify: z.boolean().default(false) }).parse(req.body);
    const p = await one<{ code: string; tg_id: number; status: string }>(ctx.db, 'SELECT p.code, p.status, u.tg_id FROM participants p JOIN users u ON u.id = p.user_id WHERE p.id = ?', [id]);
    if (!p) return bad(reply, 'not_found', 404);
    await run(ctx.db, 'UPDATE participants SET status = ?, note = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [b.status, b.note || null, id]);
    await audit(ctx, req.smyActor ?? null, 'participant.status', p.code, { from: p.status, to: b.status, note: b.note });
    if (b.notify && p.status !== b.status) {
      const tg = await ctx.tg();
      const text = b.status === 'cancelled' ? T.revoked(p.code, b.note) : p.status === 'cancelled' ? T.restored(p.code) : null;
      if (tg && text) await tg.call('sendMessage', { chat_id: p.tg_id, text }).catch(() => undefined);
    }
    return { ok: true };
  });

  /** Belgi qo'yilgan rasm (Telegramdan server orqali — token brauzerga chiqmaydi). */
  r.get('/photos/:id', need('view'), async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const ph = await one<{ telegram_file_id: string | null; tmp_path: string | null }>(ctx.db, 'SELECT telegram_file_id, tmp_path FROM photos WHERE id = ?', [id]);
    if (!ph) return bad(reply, 'not_found', 404);
    let data: Buffer | null = null;
    if (ph.telegram_file_id) {
      const tg = await ctx.tg();
      if (tg) data = (await tg.download(ph.telegram_file_id).catch(() => null))?.data ?? null;
    }
    if (!data && ph.tmp_path) data = await readFile(ph.tmp_path).catch(() => null);
    if (!data) return bad(reply, 'unavailable', 404);
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=3600').send(data);
  });

  if (full) r.post('/photos/:id/retry', async (req) => {
    const id = Number((req.params as { id: string }).id);
    await run(ctx.db, "UPDATE photos SET status = IF(telegram_file_id IS NULL, 'queued', 'stored'), attempts = 0, next_try_at = UTC_TIMESTAMP(3) WHERE id = ? AND status = 'failed'", [id]);
    ctx.kick();
    return { ok: true };
  });

  r.get('/rejections', need('view'), async () => {
    const items = await all(ctx.db,
      `SELECT r.id, r.reason, r.score, r.created_at, u.full_name, u.username, u.phone FROM photo_rejections r JOIN users u ON u.id = r.user_id
       ORDER BY r.id DESC LIMIT 100`);
    return { items: items.map((x) => ({ id: n(x.id), reason: x.reason, score: x.score === null ? null : n(x.score), createdAt: x.created_at, name: x.full_name, username: x.username, phone: x.phone ? nicePhone(String(x.phone)) : null })) };
  });

  if (full) smyOnly(r, ctx);
  registerRest(r, ctx, need, full);
}

function smyOnly(r: FastifyInstance, ctx: Ctx): void {
  // --- sozlamalar ---
  r.get('/settings', async () => {
    const sec = await ctx.settings.secrets();
    return { settings: await ctx.settings.get(), bot: { connected: !!sec.botToken, username: sec.botUsername }, ai: { configured: !!sec.aiKey, defaultModel: DEFAULT_AI_MODEL }, webhookUrl: `${ctx.cfg.PUBLIC_URL}/tg/webhook` };
  });
  r.put('/settings', async (req, reply) => {
    const patch = publicSettingsSchema.partial().safeParse(req.body);
    if (!patch.success) return reply.code(400).send({ error: 'invalid', issues: patch.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) });
    const next = await ctx.settings.update(patch.data);
    await audit(ctx, req.smyActor ?? null, 'settings.update', null, Object.keys(patch.data));
    return { settings: next };
  });

  /** K9: Gemini kaliti (shifrlab saqlanadi, qaytarilmaydi). Saqlashdan oldin kalit sinab ko'riladi. */
  r.put('/ai', async (req, reply) => {
    // Kalit ichidagi ko'rinmas belgilar/bo'shliqlar (nusxalashda tushib qoladi) olib tashlanadi
    const raw = (req.body as { key?: unknown } | null)?.key;
    const key = typeof raw === 'string' ? raw.replace(/[\s\u200B-\u200D\uFEFF"'`]/g, '') : raw;
    const b = z.object({ key: z.string().min(20).max(300).regex(/^[A-Za-z0-9._~+/=-]+$/).nullable() }).safeParse({ key });
    const fail = (code: string, message: string, status = 400) => reply.code(status).send({ error: { code, message } });
    if (!b.success) return fail('key_format', `Kalit ko'rinishi noto'g'ri (${typeof key === 'string' ? key.length : 0} belgi). AI Studio'dan kalitni nusxalash tugmasi bilan qayta nusxalang.`);
    if (b.data.key) {
      const res = await fetch(`${ctx.cfg.GEMINI_API_BASE}/v1beta/models?pageSize=1`, { headers: { 'x-goog-api-key': b.data.key }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
      if (!res) return fail('ai_unreachable', "Konkurs serveri Google bilan bog'lana olmadi. Birozdan keyin qayta urinib ko'ring.", 502);
      if (!res.ok && res.status !== 429) {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string; status?: string } } | null;
        const gm = (j?.error?.message ?? '').replace(/AIza[0-9A-Za-z_-]+/g, '***').slice(0, 200);
        req.log.warn({ status: res.status, gstatus: j?.error?.status, gm }, 'gemini key check failed');
        if (/location is not supported/i.test(gm)) return fail('ai_region', `Google bu server joylashgan mamlakatdan Gemini'ga ruxsat bermayapti. (${gm})`);
        if (/not been used|disabled|SERVICE_DISABLED/i.test(gm + (j?.error?.status ?? ''))) return fail('ai_disabled', `Kalit loyihasida Gemini API yoqilmagan. AI Studio'da yangi kalit oching. (${gm})`);
        return fail('key_invalid', `Google kalitni qabul qilmadi: ${gm || `HTTP ${res.status}`}. Yangi kalit yaratilgan bo'lsa, 1–2 daqiqa kutib qayta urinib ko'ring.`);
      }
    }
    await ctx.settings.setAiKey(b.data.key);
    await audit(ctx, req.smyActor ?? null, b.data.key ? 'ai.key_set' : 'ai.key_remove', null);
    return { ok: true, configured: !!b.data.key };
  });
  /** Sinov: rasm yuborib AI qarorini ko'rish (ishtirokchi yaratilmaydi). */
  r.post('/ai/test', { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    const b = z.object({ imageBase64: z.string().min(100).max(9_000_000) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'image');
    const { aiKey } = await ctx.settings.secrets();
    if (!aiKey) return bad(reply, 'no_key', 409);
    let jpeg: Buffer;
    try {
      const { Jimp } = await import('jimp');
      const img = await Jimp.read(Buffer.from(b.data.imageBase64, 'base64'));
      const { width: w, height: h } = img.bitmap;
      if (Math.max(w, h) > 1024) { if (w >= h) img.resize({ w: 1024 }); else img.resize({ h: 1024 }); }
      jpeg = await img.getBuffer('image/jpeg', { quality: 82 });
    } catch { return bad(reply, 'image'); }
    const s = await ctx.settings.get();
    const t0 = Date.now();
    const v = await checkProduct({ base: ctx.cfg.GEMINI_API_BASE, key: aiKey, model: s.aiModel, hint: s.aiHint, assetsDir: ctx.assetsDir, jpeg });
    if (!v) return reply.code(502).send({ error: 'ai_failed' });
    return { ...v, ms: Date.now() - t0 };
  });

  /** Ishtirokchini butunlay o'chirish: raqam va rasm yozuvi o'chadi, odam qaytadan qatnasha oladi. */
  r.delete('/participants/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const notify = (req.query as { notify?: string }).notify === '1';
    const p = await one<{ code: string; tg_id: number; user_id: number; tmp_path: string | null }>(ctx.db,
      'SELECT p.code, p.user_id, u.tg_id, ph.tmp_path FROM participants p JOIN users u ON u.id = p.user_id LEFT JOIN photos ph ON ph.participant_id = p.id WHERE p.id = ?', [id]);
    if (!p) return bad(reply, 'not_found', 404);
    await tx(ctx.db, async (c) => {
      await run(c, 'DELETE FROM photos WHERE participant_id = ?', [id]);
      await run(c, 'DELETE FROM participants WHERE id = ?', [id]);
    });
    if (p.tmp_path) await unlink(p.tmp_path).catch(() => undefined);
    await audit(ctx, req.smyActor ?? null, 'participant.delete', p.code, { notify });
    if (notify) {
      const tg = await ctx.tg();
      if (tg) await tg.call('sendMessage', { chat_id: p.tg_id, text: T.deleted(p.code), reply_markup: cameraButton(ctx) }).catch(() => undefined);
    }
    return { ok: true };
  });

  /** Bot tokenini ulash: getMe → webhook → menyu tugmasi. Token shifrlab saqlanadi va qaytarilmaydi. */
  r.post('/bot', async (req, reply) => {
    const b = z.object({ token: z.string().trim().regex(/^\d{5,15}:[A-Za-z0-9_-]{30,64}$/) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'token_format');
    const api = new TgApi(ctx.cfg.TG_API_BASE, b.data.token);
    let me: { username?: string };
    try { me = await api.call<{ username?: string }>('getMe'); } catch { return bad(reply, 'token_invalid'); }
    const secret = await ctx.settings.rotateWebhookSecret();
    try {
      await api.call('setWebhook', {
        url: `${ctx.cfg.PUBLIC_URL}/tg/webhook`, secret_token: secret, max_connections: 20,
        allowed_updates: ['message', 'my_chat_member'], drop_pending_updates: false,
      });
    } catch (e) { return reply.code(502).send({ error: 'webhook', detail: e instanceof TgError ? e.description : 'xato' }); }
    await api.call('setMyCommands', { commands: [{ command: 'start', description: 'Boshlash' }, { command: 'rules', description: 'Qoidalar' }, { command: 'help', description: 'Yordam' }] }).catch(() => undefined);
    await api.call('setChatMenuButton', { menu_button: { type: 'commands' } }).catch(() => undefined);
    await ctx.settings.setBot(b.data.token, me.username ?? null);
    await audit(ctx, req.smyActor ?? null, 'bot.connect', me.username ?? null);
    return { ok: true, username: me.username ?? null };
  });
  r.delete('/bot', async (req) => {
    const tg = await ctx.tg();
    if (tg) await tg.call('deleteWebhook').catch(() => undefined);
    await ctx.settings.setBot(null, null);
    await audit(ctx, req.smyActor ?? null, 'bot.disconnect', null);
    return { ok: true };
  });
  r.get('/bot/webhook', async (_req, reply) => {
    const tg = await ctx.tg();
    if (!tg) return bad(reply, 'no_bot', 409);
    const w = await tg.call<{ url?: string; pending_update_count?: number; last_error_message?: string; last_error_date?: number }>('getWebhookInfo');
    return { url: w.url ?? '', pending: w.pending_update_count ?? 0, lastError: w.last_error_message ?? null, lastErrorAt: w.last_error_date ? new Date(w.last_error_date * 1000).toISOString() : null };
  });
  /** Saqlash kanalini tekshirish: bot admin bo'lib rasm yubora oladimi. */
  r.post('/bot/test-channel', async (req, reply) => {
    const b = z.object({ chatId: z.string().regex(/^-?\d{5,20}$|^@[A-Za-z0-9_]{5,32}$/) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'chat_format');
    const tg = await ctx.tg();
    if (!tg) return bad(reply, 'no_bot', 409);
    try {
      const chat = await tg.call<{ id: number; title?: string; type: string }>('getChat', { chat_id: b.data.chatId });
      const m = await tg.call<{ message_id: number }>('sendMessage', { chat_id: chat.id, text: `Tekshiruv: konkurs rasmlari shu yerda saqlanadi (${fmtTashkent(new Date())}).` });
      return { ok: true, id: String(chat.id), title: chat.title ?? '', type: chat.type, messageId: m.message_id };
    } catch (e) { return reply.code(422).send({ error: 'channel', detail: e instanceof TgError ? e.description : 'xato' }); }
  });
  /** Bosh rasm (banner): rasmni kanalga/adminga yuborib file_id olish o'rniga — URL yoki file_id. */
  r.post('/bot/banner', async (req, reply) => {
    const b = z.object({ imageBase64: z.string().max(7_000_000) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'image');
    const s = await ctx.settings.get();
    const tg = await ctx.tg();
    const target = s.storageChannels[0];
    if (!tg || !target) return bad(reply, 'no_channel', 409);
    const buf = Buffer.from(b.data.imageBase64, 'base64');
    if (!(buf[0] === 0xff && buf[1] === 0xd8) && !(buf[0] === 0x89 && buf[1] === 0x50)) return bad(reply, 'image');
    const m = await tg.sendPhotoFile(target, buf, 'Bosh rasm (banner)');
    const fileId = m.photo?.[m.photo.length - 1]?.file_id ?? null;
    await ctx.settings.update({ bannerFileId: fileId });
    await audit(ctx, req.smyActor ?? null, 'settings.banner', null);
    return { ok: true, bannerFileId: fileId };
  });

}

function registerRest(r: FastifyInstance, ctx: Ctx, need: Need, full: boolean): void {
  // --- e'lonlar ---
  r.get('/broadcasts', need('broadcast'), async () => ({ items: (await all(ctx.db, 'SELECT id, actor, audience, LEFT(text, 300) AS text, status, total, sent, failed, created_at, finished_at FROM broadcasts ORDER BY id DESC LIMIT 30')).map((x) => ({
    id: n(x.id), actor: x.actor, audience: x.audience, text: x.text, status: x.status, total: n(x.total), sent: n(x.sent), failed: n(x.failed), createdAt: x.created_at, finishedAt: x.finished_at,
  })) }));
  r.post('/broadcasts', need('broadcast'), async (req, reply) => {
    const b = z.object({ audience: z.enum(['participants', 'registered', 'all']), text: z.string().trim().min(2).max(4000) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'invalid');
    if (await one(ctx.db, "SELECT id FROM broadcasts WHERE status = 'running' LIMIT 1")) return bad(reply, 'running', 409);
    const total = n((await one(ctx.db, `SELECT COUNT(*) AS n FROM users u ${audienceSql(b.data.audience)}`))?.n);
    const res = await run(ctx.db, "INSERT INTO broadcasts (actor, audience, text, status, total, next_try_at, created_at) VALUES (?, ?, ?, 'running', ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
      [req.smyActor ?? null, b.data.audience, b.data.text, total]);
    await audit(ctx, req.smyActor ?? null, 'broadcast.start', String(res.insertId), { audience: b.data.audience, total });
    ctx.kick();
    return { id: res.insertId, total };
  });
  r.post('/broadcasts/:id/stop', need('broadcast'), async (req) => {
    const id = Number((req.params as { id: string }).id);
    await run(ctx.db, "UPDATE broadcasts SET status = 'stopped', finished_at = UTC_TIMESTAMP(3) WHERE id = ? AND status = 'running'", [id]);
    await audit(ctx, req.smyActor ?? null, 'broadcast.stop', String(id));
    return { ok: true };
  });

  // --- g'oliblarni aniqlash (tasodifiy, kriptografik) ---
  r.get('/draws', need('view'), async () => ({ items: (await all(ctx.db, 'SELECT id, actor, title, winners_count, pool_size, include_suspicious, result, created_at FROM draws ORDER BY id DESC LIMIT 20')).map((x) => ({
    id: n(x.id), actor: x.actor, title: x.title, winnersCount: n(x.winners_count), poolSize: n(x.pool_size), includeSuspicious: !!x.include_suspicious,
    winners: typeof x.result === 'string' ? JSON.parse(x.result) : x.result, createdAt: x.created_at,
  })) }));
  r.post('/draws', need('draw'), async (req, reply) => {
    const b = z.object({ title: z.string().trim().min(2).max(120), count: z.number().int().min(1).max(100), includeSuspicious: z.boolean().default(false), excludePrevious: z.boolean().default(true) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'invalid');
    const statuses = b.data.includeSuspicious ? ['active', 'suspicious'] : ['active'];
    let pool = await all<{ id: number; code: string; full_name: string; phone: string; username: string | null }>(ctx.db,
      `SELECT p.id, p.code, u.full_name, u.phone, u.username FROM participants p JOIN users u ON u.id = p.user_id
       WHERE p.status IN (?) AND u.banned = 0 ORDER BY p.seq`, [statuses]);
    if (b.data.excludePrevious) {
      const prev = new Set<string>();
      for (const d of await all<{ result: unknown }>(ctx.db, 'SELECT result FROM draws')) {
        const list = (typeof d.result === 'string' ? JSON.parse(d.result) : d.result) as { code: string }[];
        for (const w of list) prev.add(w.code);
      }
      pool = pool.filter((p) => !prev.has(p.code));
    }
    if (pool.length < b.data.count) return reply.code(409).send({ error: 'pool', poolSize: pool.length });
    const a = pool.slice();
    for (let i = 0; i < b.data.count; i++) { const j = i + randomInt(a.length - i); [a[i], a[j]] = [a[j]!, a[i]!]; }
    const winners = a.slice(0, b.data.count).map((w, i) => ({ place: i + 1, code: w.code, name: w.full_name, phone: nicePhone(w.phone), username: w.username }));
    const res = await run(ctx.db, 'INSERT INTO draws (actor, title, winners_count, pool_size, include_suspicious, result, created_at) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
      [req.smyActor ?? null, b.data.title, b.data.count, pool.length, b.data.includeSuspicious ? 1 : 0, JSON.stringify(winners)]);
    await audit(ctx, req.smyActor ?? null, 'draw', String(res.insertId), { count: b.data.count, pool: pool.length });
    return { id: res.insertId, poolSize: pool.length, winners };
  });

  if (full) r.get('/logs', async () => ({ items: (await all(ctx.db, 'SELECT id, actor, action, target, details, created_at FROM admin_logs ORDER BY id DESC LIMIT 100')).map((x) => ({
    id: n(x.id), actor: x.actor, action: x.action, target: x.target, details: x.details, createdAt: x.created_at,
  })) }));

  /** CSV (Excel'da ochiladi): barcha ishtirokchilar. */
  r.get('/export.csv', need('export'), async (req, reply) => {
    const rows = await all(ctx.db, `SELECT p.code, p.status, p.screen_score, p.created_at, u.full_name, u.phone, u.username, u.tg_id
      FROM participants p JOIN users u ON u.id = p.user_id ORDER BY p.seq`);
    const cell = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[";\n\r]|^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
    const lines = ['Raqam;Holat;Ekran bali;Sana (Toshkent);Ism;Telefon;Username;Telegram ID'];
    for (const x of rows) lines.push([x.code, x.status, x.screen_score, fmtTashkent(new Date(x.created_at as string)), x.full_name, nicePhone(String(x.phone ?? '')), x.username ? `@${x.username}` : '', x.tg_id].map(cell).join(';'));
    await audit(ctx, req.smyActor ?? null, 'export', null, { rows: rows.length });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="barff-konkurs.csv"').send('\uFEFF' + lines.join('\r\n'));
  });
}

function row(p: Record<string, unknown>) {
  return {
    id: n(p.id), code: p.code as string, seq: n(p.seq), status: p.status as string, screenScore: p.screen_score === null ? null : n(p.screen_score),
    note: (p.note as string | null) ?? null, createdAt: p.created_at, tgId: n(p.tg_id), username: (p.username as string | null) ?? null,
    name: (p.full_name as string | null) ?? '', phone: nicePhone(String(p.phone ?? '')), botBlocked: !!p.bot_blocked,
    photoId: p.photo_id ? n(p.photo_id) : null, photoStatus: (p.photo_status as string | null) ?? null,
    ai: p.ai_verdict ? { verdict: p.ai_verdict as string, confidence: p.ai_confidence === null ? null : n(p.ai_confidence), reason: (p.ai_reason as string | null) ?? '' } : null,
  };
}

// --- zavod paneli hisoblari (faqat SMY) ---
const permsSchema = z.object({ moderate: z.boolean(), export: z.boolean(), draw: z.boolean(), broadcast: z.boolean() });
export type Perms = z.infer<typeof permsSchema>;
export const NO_PERMS: Perms = { moderate: false, export: false, draw: false, broadcast: false };
export function parsePerms(v: unknown): Perms {
  try { const p = permsSchema.partial().parse(typeof v === 'string' ? JSON.parse(v) : v); return { ...NO_PERMS, ...p }; } catch { return { ...NO_PERMS }; }
}
const loginSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/);
const passwordSchema = z.string().min(8).max(100);
const nameSchema = z.string().trim().min(2).max(80);
export const BCRYPT_COST = 10;

function panelUserRoutes(r: FastifyInstance, ctx: Ctx): void {
  r.get('/panel-users', async () => {
    const rows = await all(ctx.db, `SELECT u.id, u.login, u.name, u.perms, u.disabled, u.locked_until, u.last_login_at, u.last_login_ip, u.created_at,
      (SELECT COUNT(*) FROM panel_sessions s WHERE s.user_id = u.id AND s.expires_at > UTC_TIMESTAMP(3)) AS sessions
      FROM panel_users u ORDER BY u.id`);
    return {
      panelUrl: `${ctx.cfg.PUBLIC_URL}/panel/`,
      items: rows.map((x) => ({
        id: n(x.id), login: x.login as string, name: x.name as string, perms: parsePerms(x.perms), disabled: !!x.disabled,
        locked: !!x.locked_until && new Date(x.locked_until as string).getTime() > Date.now(),
        lastLoginAt: x.last_login_at ?? null, lastLoginIp: x.last_login_ip ?? null, sessions: n(x.sessions), createdAt: x.created_at,
      })),
    };
  });
  r.post('/panel-users', async (req, reply) => {
    const b = z.object({ login: loginSchema, name: nameSchema, password: passwordSchema, perms: permsSchema.partial().default({}) }).safeParse(req.body);
    if (!b.success) return bad(reply, 'invalid');
    if (await one(ctx.db, 'SELECT id FROM panel_users WHERE login = ?', [b.data.login])) return bad(reply, 'login_taken', 409);
    const hash = await bcrypt.hash(b.data.password, BCRYPT_COST);
    const res = await run(ctx.db, 'INSERT INTO panel_users (login, name, password_hash, perms, created_at, updated_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))',
      [b.data.login, b.data.name, hash, JSON.stringify({ ...NO_PERMS, ...b.data.perms })]);
    await audit(ctx, req.smyActor ?? null, 'panel_user.create', b.data.login);
    return { id: res.insertId };
  });
  r.put('/panel-users/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ name: nameSchema.optional(), password: passwordSchema.optional(), perms: permsSchema.partial().optional(), disabled: z.boolean().optional() }).safeParse(req.body);
    if (!b.success) return bad(reply, 'invalid');
    const u = await one<{ login: string; perms: unknown }>(ctx.db, 'SELECT login, perms FROM panel_users WHERE id = ?', [id]);
    if (!u) return bad(reply, 'not_found', 404);
    const sets: string[] = [];
    const params: unknown[] = [];
    if (b.data.name !== undefined) { sets.push('name = ?'); params.push(b.data.name); }
    if (b.data.perms) { sets.push('perms = ?'); params.push(JSON.stringify({ ...parsePerms(u.perms), ...b.data.perms })); }
    if (b.data.disabled !== undefined) { sets.push('disabled = ?'); params.push(b.data.disabled ? 1 : 0); }
    if (b.data.password) { sets.push('password_hash = ?', 'failed_count = 0', 'locked_until = NULL'); params.push(await bcrypt.hash(b.data.password, BCRYPT_COST)); }
    if (!sets.length) return { ok: true };
    await run(ctx.db, `UPDATE panel_users SET ${sets.join(', ')}, updated_at = UTC_TIMESTAMP(3) WHERE id = ?`, [...params, id]);
    // Parol almashsa yoki hisob o'chirilsa — barcha kirishlar bekor
    if (b.data.password || b.data.disabled) await run(ctx.db, 'DELETE FROM panel_sessions WHERE user_id = ?', [id]);
    await audit(ctx, req.smyActor ?? null, 'panel_user.update', u.login, { fields: Object.keys(b.data).filter((k) => k !== 'password'), password: !!b.data.password });
    return { ok: true };
  });
  r.post('/panel-users/:id/logout', async (req) => {
    const id = Number((req.params as { id: string }).id);
    await run(ctx.db, 'DELETE FROM panel_sessions WHERE user_id = ?', [id]);
    await run(ctx.db, 'UPDATE panel_users SET failed_count = 0, locked_until = NULL WHERE id = ?', [id]);
    await audit(ctx, req.smyActor ?? null, 'panel_user.logout', String(id));
    return { ok: true };
  });
  r.delete('/panel-users/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const u = await one<{ login: string }>(ctx.db, 'SELECT login FROM panel_users WHERE id = ?', [id]);
    if (!u) return bad(reply, 'not_found', 404);
    await run(ctx.db, 'DELETE FROM panel_users WHERE id = ?', [id]);
    await audit(ctx, req.smyActor ?? null, 'panel_user.delete', u.login);
    return { ok: true };
  });
}

export type { FastifyRequest };
