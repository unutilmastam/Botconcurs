import Fastify, { type FastifyInstance } from 'fastify';
import { Jimp } from 'jimp';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { makeCtx, type Ctx } from '../src/context.js';
import { createDb, type Db } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { smySignature, SMY_PREFIX } from '../src/routes/smy.js';
import { signInitData } from '../src/telegram/initdata.js';
import { processPhotos } from '../src/worker.js';
import { asPhoto, asScreenShot } from './simulate.js';

const URL_DB = process.env.TEST_DATABASE_URL ?? 'mysql://konkurs:konkurs@127.0.0.1:3306/konkurs_test';
const TOKEN = '123456789:TEST_soxta_token_sinov_uchun_000000';
const KEY = 'k'.repeat(40);

type Call = { method: string; body: Record<string, unknown> };
let tgCalls: Call[] = [];
let tg: FastifyInstance;
let app: FastifyInstance;
let db: Db;
let ctx: Ctx;
let msgId = 100;
/** soxta Gemini javobi */
let gemini: { verdict: string; confidence: number; reason: string; screen?: boolean; quality?: string } | 'down' = { verdict: 'barff', confidence: 0.95, reason: 'BARFF shishasi' };
let geminiCalls = 0;
/** K15: soxta kanal a'zoligi va `style` ni tanimaydigan eski server */
let memberStatus = 'left';
let rejectStyle = false;

async function startMockTelegram(): Promise<string> {
  tg = Fastify();
  tg.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: 20e6 }, (_r, b, d) => {
    const txt = (b as Buffer).toString('latin1');
    const field = (n: string) => new RegExp(`name="${n}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(txt)?.[1];
    d(null, { multipart: (b as Buffer).length, chat_id: field('chat_id'), reply_markup: field('reply_markup'), caption: field('caption') ? Buffer.from(field('caption')!, 'latin1').toString('utf8') : undefined });
  });
  tg.post('/bot:token/:method', async (req, reply) => {
    const { method } = req.params as { method: string };
    const body = (req.body ?? {}) as Record<string, unknown>;
    tgCalls.push({ method, body });
    if (rejectStyle && JSON.stringify(body).includes('"style"')) return reply.code(400).send({ ok: false, error_code: 400, description: "Bad Request: can't parse reply keyboard markup JSON object" });
    if (method === 'getChatMember') return { ok: true, result: { status: memberStatus, user: { id: body.user_id } } };
    if (method === 'getMe') return { ok: true, result: { id: 1, is_bot: true, username: 'barff_konkurs_bot' } };
    if (method === 'sendPhoto') return { ok: true, result: { message_id: ++msgId, chat: { id: -100123, type: 'channel' }, photo: [{ file_id: 'small', file_unique_id: 's', width: 90, height: 90 }, { file_id: `FILE${msgId}`, file_unique_id: 'b', width: 1280, height: 1280 }] } };
    if (method === 'getChat') return { ok: true, result: { id: -100123, title: 'Saqlash', type: 'channel' } };
    if (method === 'getFile') return { ok: true, result: { file_path: 'photos/x.jpg' } };
    return { ok: true, result: { message_id: ++msgId, chat: { id: 1, type: 'private' } } };
  });
  tg.get('/v1beta/models', async (req, reply) => (req.headers['x-goog-api-key'] === 'AIzaGOODKEY_sinov_kaliti_000000000' ? { models: [] } : reply.code(400).send({ error: { message: 'API key not valid' } })));
  tg.post('/v1beta/models/:model', async (req, reply) => {
    geminiCalls++;
    if (gemini === 'down') return reply.code(503).send({ error: { message: 'overloaded' } });
    const b = req.body as { contents: { parts: unknown[] }[] };
    expect(b.contents[0]!.parts.length).toBeGreaterThanOrEqual(3); // namunalar + rasm + matn
    return { candidates: [{ content: { parts: [{ text: JSON.stringify(gemini) }] } }] };
  });
  tg.get('/file/bot:token/*', async (_req, reply) => reply.type('image/jpeg').send(Buffer.from([0xff, 0xd8, 0xff, 0xd9])));
  return tg.listen({ port: 0, host: '127.0.0.1' }).then((a) => a);
}

function smy(method: string, url: string, body?: unknown) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const time = String(Date.now());
  const actor = encodeURIComponent('Sinov Admin');
  return app.inject({
    method: method as 'GET', url: `${SMY_PREFIX}${url}`, payload: raw || undefined,
    headers: { 'x-smy-time': time, 'x-smy-actor': actor, 'x-smy-signature': smySignature(KEY, time, method, `${SMY_PREFIX}${url}`, actor, raw), ...(raw ? { 'content-type': 'application/json' } : {}) },
  });
}

let upd = 1;
const tgUser = { id: 5550001, first_name: 'Aziz', username: 'aziz' };
function bot(message: Record<string, unknown>, secret: string) {
  return app.inject({ method: 'POST', url: '/tg/webhook', headers: { 'x-telegram-bot-api-secret-token': secret, 'content-type': 'application/json' },
    payload: JSON.stringify({ update_id: upd++, message: { message_id: upd, chat: { id: tgUser.id, type: 'private' }, from: tgUser, date: 1, ...message } }) });
}
const lastText = () => [...tgCalls].reverse().find((c) => c.method === 'sendMessage')?.body.text as string;

beforeAll(async () => {
  const base = await startMockTelegram();
  db = createDb(URL_DB);
  for (const t of ['prizes', 'panel_sessions', 'panel_users', 'draws', 'broadcasts', 'settings', 'admin_logs', 'capture_tokens', 'photo_rejections', 'photos', 'participants', 'counters', 'users', 'schema_migrations']) await db.query(`DROP TABLE IF EXISTS ${t}`);
  await migrate(db, join(__dirname, '../migrations'));
  const cfg = loadConfig({ DATABASE_URL: URL_DB, APP_SECRET: 's'.repeat(40), PUBLIC_URL: 'https://konkurs.example.uz', SMY_KEY: KEY, TG_API_BASE: base, GEMINI_API_BASE: base, WORKER: 'off', TMP_DIR: mkdtempSync(join(tmpdir(), 'kk-')), NODE_ENV: 'test' });
  ctx = makeCtx(cfg, db, Fastify().log, join(__dirname, '../assets'));
  app = await buildApp(ctx);
}, 30_000);
afterAll(async () => { await app?.close(); await tg?.close(); await db?.end(); });

describe('SMY boshqaruv API', () => {
  it('imzosiz yoki noto‘g‘ri imzo — 401', async () => {
    expect((await app.inject({ method: 'GET', url: `${SMY_PREFIX}/status` })).statusCode).toBe(401);
    const time = String(Date.now());
    const r = await app.inject({ method: 'GET', url: `${SMY_PREFIX}/status`, headers: { 'x-smy-time': time, 'x-smy-signature': smySignature('x'.repeat(40), time, 'GET', `${SMY_PREFIX}/status`, '', '') } });
    expect(r.statusCode).toBe(401);
  });
  it('takroriy so‘rov rad etiladi', async () => {
    const time = String(Date.now());
    const h = { 'x-smy-time': time, 'x-smy-signature': smySignature(KEY, time, 'GET', `${SMY_PREFIX}/status`, '', '') };
    expect((await app.inject({ method: 'GET', url: `${SMY_PREFIX}/status`, headers: h })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `${SMY_PREFIX}/status`, headers: h })).statusCode).toBe(401);
  });
  it('bot ulash va sozlamalar', async () => {
    const bad = await smy('POST', '/bot', { token: 'abc' });
    expect(bad.statusCode).toBe(400);
    const r = await smy('POST', '/bot', { token: TOKEN });
    expect(r.json()).toMatchObject({ ok: true, username: 'barff_konkurs_bot' });
    const wh = tgCalls.find((c) => c.method === 'setWebhook')!;
    expect(wh.body.url).toBe('https://konkurs.example.uz/tg/webhook');
    expect(String(wh.body.secret_token).length).toBeGreaterThan(20);
    const s = await smy('PUT', '/settings', { storageChannels: ['-100123'], contestTitle: 'BARFF Grand Giveaway' });
    expect(s.statusCode).toBe(200);
    const g = await smy('GET', '/settings');
    expect(JSON.stringify(g.json())).not.toContain(TOKEN);
  });
});

describe("to'liq oqim: bot → kamera → raqam", () => {
  let secret = '';
  let initData = '';
  it('webhook maxfiy sarlavhasiz — 401', async () => {
    secret = (await ctx.settings.secrets()).webhookSecret;
    const r = await app.inject({ method: 'POST', url: '/tg/webhook', payload: { update_id: 1 } });
    expect(r.statusCode).toBe(401);
  });
  it("ro'yxatdan o'tish: ism → telefon (faqat o'z kontakti)", async () => {
    tgCalls = [];
    await bot({ text: '/start' }, secret);
    expect(JSON.stringify(tgCalls.map((c) => c.body))).toContain('Aziz');
    // faqat bitta tugma: «Konkursda qatnashish»
    expect(JSON.stringify(tgCalls.at(-1)?.body.reply_markup)).toBe(JSON.stringify({ keyboard: [[{ text: '🎁 Konkursda qatnashish', style: 'success' }]], resize_keyboard: true, is_persistent: true }));
    await bot({ text: 'Konkursda qatnashish' }, secret);
    expect(lastText()).toContain('Ism va familiyangizni');
    await bot({ text: 'a' }, secret);
    expect(lastText()).toContain("to'g'ri yozing");
    await bot({ text: 'Aziz Karimov' }, secret);
    expect(lastText()).toContain('Telefon');
    await bot({ text: '+998901234567' }, secret);
    expect(lastText()).toContain("qo'lda yozmang");
    await bot({ contact: { phone_number: '998907777777', user_id: 999 } }, secret);
    expect(lastText()).toContain("o'zingizning");
    await bot({ contact: { phone_number: '998901234567', user_id: tgUser.id } }, secret);
    const cam = [...tgCalls].reverse().find((c) => c.method === 'sendMessage')!;
    expect(JSON.stringify(cam.body.reply_markup)).toContain('https://konkurs.example.uz/app/');
    // hali raqam berilmagan
    expect(JSON.stringify(tgCalls)).not.toContain('BARFF-0');
  });
  it('mini app: initData imzosi tekshiriladi', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/app/me', headers: { 'x-init-data': 'user=1&hash=00' } })).statusCode).toBe(401);
    initData = signInitData(tgUser, TOKEN);
    const r = await app.inject({ method: 'GET', url: '/api/app/me', headers: { 'x-init-data': initData } });
    expect(r.json()).toMatchObject({ status: 'ready', name: 'Aziz Karimov' });
  });
  it('kamera ruxsatisiz rasm qabul qilinmaydi', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/app/photo', headers: { 'x-init-data': initData, 'content-type': 'image/jpeg' }, payload: Buffer.from([0xff, 0xd8, 0xff, 1, 2]) });
    expect(r.statusCode).toBe(403);
  });
  it('ekrandan olingan rasm rad etiladi', async () => {
    const src = await Jimp.read(join(__dirname, '../../../barff-diler/assets/products/olcha/olcha-350-front.png')).catch(() => null);
    if (!src) return;
    const tok = (await app.inject({ method: 'POST', url: '/api/app/capture-token', headers: { 'x-init-data': initData } })).json().token as string;
    const r = await app.inject({ method: 'POST', url: '/api/app/photo', headers: { 'x-init-data': initData, 'x-capture-token': tok, 'content-type': 'image/jpeg' }, payload: await asScreenShot(src, 4, 2.5) });
    expect(r.json().error).toBe('screen');
  }, 30_000);
  it('jonli rasm → raqam BARFF-000001, navbat → kanal → ishtirokchiga xabar', async () => {
    const tok = (await app.inject({ method: 'POST', url: '/api/app/capture-token', headers: { 'x-init-data': initData } })).json().token as string;
    const photo = readFileSync(join(__dirname, 'fixtures', 'live.jpg'));
    // K14: avval tekshirish — ro'yxatga olmaydi, token ishlatilmaydi, AI bir marta chaqiriladi
    const noTok = await app.inject({ method: 'POST', url: '/api/app/check', headers: { 'x-init-data': initData, 'content-type': 'image/jpeg' }, payload: photo });
    expect(noTok.statusCode).toBe(403);
    const chk = await app.inject({ method: 'POST', url: '/api/app/check', headers: { 'x-init-data': initData, 'x-capture-token': tok, 'content-type': 'image/jpeg' }, payload: photo });
    expect(chk.statusCode, chk.body).toBe(200);
    expect(chk.json()).toEqual({ ok: true });
    expect((await db.query('SELECT COUNT(*) AS n FROM participants'))[0]).toMatchObject([{ n: 0 }]);
    const r = await app.inject({ method: 'POST', url: '/api/app/photo', headers: { 'x-init-data': initData, 'x-capture-token': tok, 'content-type': 'image/jpeg' }, payload: photo });
    expect(r.statusCode).toBe(200);
    expect(r.json().code).toBe('BARFF-000001');
    // token bir martalik
    const again = await app.inject({ method: 'POST', url: '/api/app/photo', headers: { 'x-init-data': initData, 'x-capture-token': tok, 'content-type': 'image/jpeg' }, payload: photo });
    expect(again.statusCode).toBe(409);
    tgCalls = [];
    expect(await processPhotos(ctx)).toBe(1);
    const sends = tgCalls.filter((c) => c.method === 'sendPhoto');
    expect(sends).toHaveLength(2); // kanal + ishtirokchiga chipta (K17: rasm)
    expect(sends[1]!.body.chat_id).toBe(String(tgUser.id));
    expect(String(sends[1]!.body.caption)).toContain('BARFF-000001');
    const ph = (await db.query('SELECT status, tmp_path, telegram_file_id FROM photos'))[0] as { status: string; tmp_path: string | null; telegram_file_id: string }[];
    expect(ph[0]).toMatchObject({ status: 'stored', tmp_path: null });
  }, 30_000);
  it('ikkinchi marta qatnasha olmaydi', async () => {
    await bot({ text: 'Konkursda qatnashish' }, secret);
    expect(lastText()).toContain('BARFF-000001');
    const r = await app.inject({ method: 'POST', url: '/api/app/capture-token', headers: { 'x-init-data': initData } });
    expect(r.statusCode).toBe(409);
  });
  it('SMY: ro‘yxat, holat, CSV; g‘olib aniqlash yo‘q', async () => {
    const st = (await smy('GET', '/status')).json();
    expect(st.counts.active + st.counts.suspicious).toBe(1);
    const list = (await smy('GET', '/participants?q=Aziz')).json();
    expect(list.items[0]).toMatchObject({ code: 'BARFF-000001', name: 'Aziz Karimov', phone: '+998 90 123 45 67' });
    // BARFF admin «Hammasi»: bo'sh status va qidiruv — xato emas
    const allList = await smy('GET', '/participants?q=&status=&page=1&size=30');
    expect(allList.statusCode, allList.body).toBe(200);
    expect(allList.json().total).toBeGreaterThanOrEqual(1);
    // K14: g'olib aniqlash olib tashlangan
    expect((await smy('POST', '/draws', { title: 'Bosh sovrin', count: 1 })).statusCode).toBe(404);
    expect((await smy('GET', '/draws')).statusCode).toBe(404);
    const csv = await smy('GET', '/export.csv');
    expect(csv.body).toContain('BARFF-000001;');
    const logs = (await smy('GET', '/logs')).json();
    expect(logs.items.some((l: { actor: string }) => l.actor === 'Sinov Admin')).toBe(true);
    const pause = await smy('PUT', '/settings', { paused: true });
    expect(pause.statusCode).toBe(200);
  });
});

describe('AI tekshiruv va ishtirokchini o‘chirish', () => {
  const initData = () => signInitData(tgUser, TOKEN);
  /** K21: o'chirish ro'yxatni ham o'chiradi — qaytadan ro'yxatdan o'tish */
  const reg = async () => {
    const sec = (await ctx.settings.secrets()).webhookSecret;
    await bot({ text: '🎁 Konkursda qatnashish' }, sec);
    await bot({ text: 'Aziz Karimov' }, sec);
    await bot({ contact: { phone_number: '998901234567', user_id: tgUser.id } }, sec);
  };
  const shoot = async () => {
    const tok = (await app.inject({ method: 'POST', url: '/api/app/capture-token', headers: { 'x-init-data': initData() } })).json().token as string;
    return app.inject({ method: 'POST', url: '/api/app/photo', headers: { 'x-init-data': initData(), 'x-capture-token': tok, 'content-type': 'image/jpeg' },
      payload: readFileSync(join(__dirname, 'fixtures', 'live.jpg')) });
  };
  it('Gemini kaliti: format va sinov; qaytarilmaydi', async () => {
    await smy('PUT', '/settings', { paused: false });
    expect((await smy('PUT', '/ai', { key: 'yomon kalit' })).statusCode).toBe(400);
    expect((await smy('PUT', '/ai', { key: 'AIzaBADKEY_sinov_kaliti_0000000000' })).json().error.code).toBe('key_invalid');
    expect((await smy('PUT', '/ai', { key: 'kalit yo‘q' })).json().error.code).toBe('key_format');
    // nusxalashda tushgan bo'shliq/yangi qator olib tashlanadi; nuqtali yangi kalit ko'rinishi ham formatdan o'tadi (Google tekshiradi)
    expect((await smy('PUT', '/ai', { key: ' AQ.Ab8RN6_sinov-kalit.000000000000 \n' })).json().error.code).toBe('key_invalid');
    await smy('PUT', '/ai', { key: null });
    expect((await smy('PUT', '/ai', { key: 'AIzaGOODKEY_sinov_kaliti_000000000' })).json()).toMatchObject({ ok: true, configured: true });
    const st = (await smy('GET', '/settings')).json();
    expect(st.ai.configured).toBe(true);
    expect(JSON.stringify(st)).not.toContain('GOODKEY');
  });
  it('SMY o‘chiradi → xabar boradi → qaytadan qatnasha oladi; BARFF bo‘lmasa rad', async () => {
    const list = (await smy('GET', '/participants')).json();
    const first = list.items.find((x: { code: string }) => x.code === 'BARFF-000001');
    tgCalls = [];
    expect((await smy('DELETE', `/participants/${first.id}?notify=1`)).statusCode).toBe(200);
    expect(lastText()).toContain("o'chirildi");
    expect((await smy('GET', `/participants/${first.id}`)).statusCode).toBe(404);
    // K21: saqlash kanalidagi rasm xabari ham o'chirildi
    expect(tgCalls.some((c) => c.method === 'deleteMessage' && String(c.body.chat_id) === '-100123')).toBe(true);
    // ro'yxat ham o'chdi → qaytadan ism va telefon so'raladi
    const sec = (await ctx.settings.secrets()).webhookSecret;
    await bot({ text: '🎁 Konkursda qatnashish' }, sec);
    expect(lastText()).toContain('Ism va familiyangizni');
    await bot({ text: 'Aziz Karimov' }, sec);
    await bot({ contact: { phone_number: '998901234567', user_id: tgUser.id } }, sec);
    expect(JSON.stringify(tgCalls.at(-1)?.body.reply_markup)).toContain('/app/');
    // boshqa narsa → rad etiladi, raqam berilmaydi
    gemini = { verdict: 'other', confidence: 0.9, reason: 'Boshqa brend' };
    const bad = await shoot();
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toMatchObject({ error: 'not_barff' });
    expect(bad.json().message).toContain('BARFF');
    // telefon ekranidan qayta olingan → BARFF ko'rinsa ham rad (ekran)
    gemini = { verdict: 'barff', confidence: 0.95, reason: 'Ekrandagi BARFF surati', screen: true, quality: 'poor' };
    const scr = await shoot();
    expect(scr.statusCode).toBe(422);
    expect(scr.json()).toMatchObject({ error: 'screen' });
    // sifatsiz, lekin jonli → shubhali
    gemini = { verdict: 'barff', confidence: 0.9, reason: 'xira', screen: false, quality: 'poor' };
    const poor = await shoot();
    expect(poor.statusCode).toBe(200);
    const pp = (await smy('GET', '/participants')).json().items.find((x: { code: string }) => x.code === poor.json().code);
    expect(pp).toMatchObject({ status: 'suspicious' });
    expect(pp.ai.reason).toContain('Sifatsiz');
    await smy('DELETE', `/participants/${pp.id}`);
    await reg();
    // ishonch past → qabul, lekin shubhali
    gemini = { verdict: 'barff', confidence: 0.4, reason: 'aniq emas' };
    const unsure = await shoot();
    expect(unsure.statusCode).toBe(200);
    const p2 = (await smy('GET', '/participants')).json().items.find((x: { code: string }) => x.code === unsure.json().code);
    expect(p2).toMatchObject({ status: 'suspicious', ai: { verdict: 'barff', confidence: 0.4 } });
    // yana o'chirib, AI ishlamay qolsa — to'xtatmaydi, shubhali qiladi
    await smy('DELETE', `/participants/${p2.id}`);
    await reg();
    gemini = 'down';
    const down = await shoot();
    expect(down.statusCode).toBe(200);
    const p3 = (await smy('GET', '/participants')).json().items.find((x: { code: string }) => x.code === down.json().code);
    expect(p3).toMatchObject({ status: 'suspicious', ai: { verdict: 'error' } });
    // AI o'chirilsa — chaqirilmaydi
    await smy('DELETE', `/participants/${p3.id}`);
    await reg();
    await smy('PUT', '/settings', { aiMode: 'off' });
    const before = geminiCalls;
    gemini = { verdict: 'none', confidence: 0.99, reason: '' };
    expect((await shoot()).statusCode).toBe(200);
    expect(geminiCalls).toBe(before);
    await smy('PUT', '/settings', { aiMode: 'reject' });
  }, 60_000);
  it('zavod paneli o‘chira olmaydi', async () => {
    const r = await app.inject({ method: 'DELETE', url: '/panel/api/participants/1', headers: { 'x-panel': '1' } });
    expect([401, 404]).toContain(r.statusCode);
  });
});

describe("K14: sovg'alar", () => {
  const png = async (w = 200, h = 150) => (await new Jimp({ width: w, height: h, color: 0xff7a1aff }).getBuffer('image/png')).toString('base64');
  it('SMY qo‘shadi, tahrirlaydi, o‘chiradi; noto‘g‘ri rasm — 400', async () => {
    expect((await smy('POST', '/prizes', { title: 'Sovg‘a', imageBase64: Buffer.from('salom dunyo '.repeat(20)).toString('base64') })).statusCode).toBe(400);
    const a = await smy('POST', '/prizes', { title: 'Bosh sovg‘a — Damas', description: 'Yangi avtomobil', imageBase64: await png() });
    expect(a.statusCode, a.body).toBe(200);
    const b = await smy('POST', '/prizes', { title: 'Smartfon', imageBase64: await png(64, 64) });
    expect(b.statusCode).toBe(200);
    const list = (await smy('GET', '/prizes')).json();
    expect(list.items.map((x: { title: string }) => x.title)).toEqual(['Bosh sovg‘a — Damas', 'Smartfon']);
    const img = await smy('GET', `/prizes/${a.json().id}/image`);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.rawPayload[0]).toBe(0xff);
    expect((await smy('PUT', `/prizes/${b.json().id}`, { title: 'iPhone', sort: 0 })).statusCode).toBe(200);
    expect((await smy('GET', '/prizes')).json().items[0].title).toBe('iPhone');
    expect((await smy('DELETE', `/prizes/${b.json().id}`)).statusCode).toBe(200);
    expect((await smy('GET', '/prizes')).json().items).toHaveLength(1);
    expect((await smy('DELETE', '/prizes/99999')).statusCode).toBe(404);
  });
  it('bot: /start va «Sovg‘alar» — rasm bilan; file_id eslab qolinadi', async () => {
    const sec = await ctx.settings.secrets();
    tgCalls = [];
    await bot({ text: "Sovg'alar" }, sec.webhookSecret);
    const photos = tgCalls.filter((c) => c.method === 'sendPhoto');
    expect(photos).toHaveLength(1);
    const fid = ((await db.query('SELECT tg_file_id FROM prizes'))[0] as { tg_file_id: string | null }[])[0]?.tg_file_id;
    expect(fid).toMatch(/^FILE/);
    tgCalls = [];
    await bot({ text: '/start' }, sec.webhookSecret);
    const again = tgCalls.filter((c) => c.method === 'sendPhoto');
    expect(again.at(-1)?.body.photo).toBe(fid);
    expect(String(again.at(-1)?.body.caption)).toContain('Damas');
  });
  it('zavod paneli sovg‘alarni o‘zgartira olmaydi (faqat SMY)', async () => {
    const r = await app.inject({ method: 'GET', url: '/panel/api/prizes' });
    expect([401, 404]).toContain(r.statusCode);
  });
});

describe('K15/K17: obuna shartlari, chipta, rangli tugmalar', () => {
  const u2 = { id: 5550077, first_name: 'Vali' };
  const init2 = () => signInitData(u2, TOKEN);
  const say = async (message: Record<string, unknown>) => {
    const secret = (await ctx.settings.secrets()).webhookSecret;
    return app.inject({ method: 'POST', url: '/tg/webhook', headers: { 'x-telegram-bot-api-secret-token': secret, 'content-type': 'application/json' },
      payload: JSON.stringify({ update_id: upd++, message: { message_id: upd, chat: { id: u2.id, type: 'private' }, from: u2, date: 1, ...message } }) });
  };
  const toU2 = () => tgCalls.filter((c) => String(c.body.chat_id) === String(u2.id));
  it('SMY manzillarni kiritadi; noto‘g‘ri havola — 400', async () => {
    expect((await smy('PUT', '/settings', { subInstagram: 'http://example.com/barff' })).statusCode).toBe(400);
    expect((await smy('PUT', '/settings', { subTelegram: 'barff' })).statusCode).toBe(400);
    const r = await smy('PUT', '/settings', { subTelegram: '@barff_uz', subInstagram: 'https://instagram.com/barff', subYoutube: 'https://youtube.com/@barff' });
    expect(r.statusCode, r.body).toBe(200);
  });
  it('ro‘yxat → rasm → obuna tugmalari → «Obuna bo‘ldim» → chipta', async () => {
    tgCalls = [];
    await say({ text: '/start' });
    const kbs = () => toU2().filter((c) => JSON.stringify(c.body.reply_markup ?? '').includes('keyboard'));
    // har qadamda faqat BITTA tugma
    const one = (c: Call | undefined) => { const k = JSON.parse(JSON.stringify(c?.body.reply_markup ?? {})) as { keyboard?: unknown[][] }; return k.keyboard?.flat().length ?? 0; };
    expect(kbs().every((c) => one(c) <= 1)).toBe(true);
    expect(JSON.stringify(kbs().at(-1)?.body.reply_markup)).toContain('🎁 Konkursda qatnashish');
    tgCalls = [];
    await say({ text: '/socials' });
    expect(lastText()).toContain('BARFF sahifalari');
    expect(JSON.stringify(toU2().at(-1)?.body.reply_markup)).toContain('https://youtube.com/@barff');
    // obuna endi rasmdan keyin — avval ism va telefon
    await say({ text: '🎁 Konkursda qatnashish' });
    expect(lastText()).toContain('Ism va familiyangizni');
    await say({ text: 'Vali Aliyev' });
    await say({ contact: { phone_number: '998901112233', user_id: u2.id } });
    // rasm (boshqa rasm — takror emas)
    gemini = { verdict: 'barff', confidence: 0.95, reason: 'BARFF shishasi' };
    const img = await Jimp.read(readFileSync(join(__dirname, 'fixtures', 'live.jpg')));
    const photo = await img.flip({ horizontal: true, vertical: false }).getBuffer('image/jpeg', { quality: 90 });
    const tok = (await app.inject({ method: 'POST', url: '/api/app/capture-token', headers: { 'x-init-data': init2() } })).json().token as string;
    const r = await app.inject({ method: 'POST', url: '/api/app/photo', headers: { 'x-init-data': init2(), 'x-capture-token': tok, 'content-type': 'image/jpeg' }, payload: photo });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().code).toBeNull(); // raqam chipta bilan keyin
    expect(r.json().subscribe.links.map((l: { kind: string }) => l.kind)).toEqual(['telegram', 'instagram', 'youtube']);
    expect((await app.inject({ url: '/api/app/me', headers: { 'x-init-data': init2() } })).json()).toMatchObject({ status: 'subscribe' });
    // navbat: rasm saqlanadi → faqat bitta «🎫 Chiptani olish» tugmasi
    tgCalls = [];
    expect(await processPhotos(ctx)).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(toU2().at(-1)?.body.reply_markup)).toBe(JSON.stringify({ keyboard: [[{ text: '🎫 Chiptani olish', style: 'success' }]], resize_keyboard: true, is_persistent: true }));
    expect(JSON.stringify(toU2().map((c) => c.body))).not.toContain('https://t.me/barff_uz');
    expect(toU2().some((c) => c.method === 'sendPhoto')).toBe(false);
    // «Chiptani olish» → sahifalar tugmalari + «Obuna bo'ldim — chiptani olish»
    tgCalls = [];
    await say({ text: '🎫 Chiptani olish' });
    const links = JSON.stringify(toU2().map((c) => c.body));
    expect(links).toContain('https://t.me/barff_uz');
    expect(links).toContain('https://instagram.com/barff');
    expect(links).toContain('https://youtube.com/@barff');
    expect(JSON.stringify(toU2().at(-1)?.body.reply_markup)).toContain("✅ Obuna bo'ldim — chiptani olish");
    // boshqa yozuv — hozirgi qadam eslatiladi (bitta tugma)
    tgCalls = [];
    await say({ text: 'salom' });
    expect(JSON.stringify(toU2().at(-1)?.body.reply_markup)).toContain('🎫 Chiptani olish');
    // Telegram kanalga obuna bo'lmagan — chipta yo'q
    memberStatus = 'left';
    const no = await app.inject({ method: 'POST', url: '/api/app/subscribed', headers: { 'x-init-data': init2() } });
    expect(no.statusCode).toBe(409);
    expect(no.json().error).toBe('not_member');
    await say({ text: "✅ Obuna bo'ldim — chiptani olish" });
    expect(lastText()).toContain("obuna bo'lmagansiz");
    expect(tgCalls.some((c) => c.method === 'getChatMember' && c.body.chat_id === '@barff_uz')).toBe(true);
    // obuna bo'ldi → chipta (rasm) raqam bilan
    memberStatus = 'member';
    tgCalls = [];
    await say({ text: "✅ Obuna bo'ldim — chiptani olish" });
    const ticket = toU2().find((c) => c.method === 'sendPhoto');
    expect(ticket, JSON.stringify(tgCalls)).toBeTruthy();
    expect(String(ticket!.body.caption)).toMatch(/BARFF-\d{6}/);
    // obuna tugmalari bo'lgan xabarlar o'chirildi
    expect(tgCalls.filter((c) => c.method === 'deleteMessage' && String(c.body.chat_id) === String(u2.id)).length).toBeGreaterThanOrEqual(1);
    // chipta bilan klaviatura olib tashlandi — tugmalar boshqa ko'rinmaydi
    expect(JSON.stringify(ticket!.body.reply_markup)).toContain('remove_keyboard');
    // K23: chipta berilgach suhbat tozalanadi — mijoz yozganlari va bot matnlari o'chadi
    const bulk = tgCalls.filter((c) => c.method === 'deleteMessages' && String(c.body.chat_id) === String(u2.id));
    expect(bulk.length, JSON.stringify(tgCalls.map((c) => c.method))).toBeGreaterThanOrEqual(1);
    const gone = bulk.flatMap((c) => c.body.message_ids as number[]);
    expect(gone.length).toBeGreaterThan(5);
    const kept = (await db.query('SELECT chat_msg_ids FROM users WHERE tg_id = ?', [u2.id]))[0] as { chat_msg_ids: string | null }[];
    expect(kept[0]!.chat_msg_ids).toBeNull();
    tgCalls = [];
    await say({ text: "✅ Obuna bo'ldim — chiptani olish" });
    expect(lastText()).toContain('allaqachon');
    expect(toU2().some((c) => c.method === 'sendPhoto')).toBe(false);
    const me = (await app.inject({ url: '/api/app/me', headers: { 'x-init-data': init2() } })).json();
    expect(me).toMatchObject({ status: 'participant' });
    // qayta bosish — chipta ikkinchi marta yuborilmaydi
    tgCalls = [];
    const again = await app.inject({ method: 'POST', url: '/api/app/subscribed', headers: { 'x-init-data': init2() } });
    expect(again.json().code).toBe(me.code);
    expect(toU2().some((c) => c.method === 'sendPhoto')).toBe(false);
  }, 30_000);
  it('eski Telegram server `style` ni tanimasa — xabar rangsiz qayta yuboriladi', async () => {
    rejectStyle = true;
    tgCalls = [];
    const secret = (await ctx.settings.secrets()).webhookSecret;
    const fresh = { id: 5550099, first_name: 'Yangi' };
    await app.inject({ method: 'POST', url: '/tg/webhook', headers: { 'x-telegram-bot-api-secret-token': secret, 'content-type': 'application/json' },
      payload: JSON.stringify({ update_id: upd++, message: { message_id: upd, chat: { id: fresh.id, type: 'private' }, from: fresh, date: 1, text: 'Bekor qilish' } }) });
    const sent = tgCalls.filter((c) => c.method === 'sendMessage');
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[1]?.body.reply_markup)).not.toContain('style');
    rejectStyle = false;
    expect((await smy('PUT', '/settings', { subTelegram: null, subInstagram: null, subYoutube: null })).statusCode).toBe(200);
  });
});

describe('saqlash kanali avtomatik', () => {
  it('bot kanalga admin qilinsa — kanal ID o‘zi yoziladi; bor bo‘lsa tegilmaydi', async () => {
    const secret = (await ctx.settings.secrets()).webhookSecret;
    const before = (await ctx.settings.get()).storageChannels;
    await ctx.settings.update({ storageChannels: [] });
    const post = (id: number, status: string) => app.inject({ method: 'POST', url: '/tg/webhook',
      headers: { 'x-telegram-bot-api-secret-token': secret, 'content-type': 'application/json' },
      payload: JSON.stringify({ update_id: upd++, my_chat_member: { chat: { id, type: 'channel', title: 'Rasmlar' }, from: tgUser, date: 1, new_chat_member: { status } } }) });
    await post(-1001111111111, 'member');
    expect((await ctx.settings.get()).storageChannels).toEqual([]);
    await post(-1001111111111, 'administrator');
    expect((await ctx.settings.get()).storageChannels).toEqual(['-1001111111111']);
    await post(-1002222222222, 'administrator');
    expect((await ctx.settings.get()).storageChannels).toEqual(['-1001111111111']);
    await ctx.settings.update({ storageChannels: before });
  });
});

describe('statik sahifalar', () => {
  it('Mini App va panel fayllari beriladi', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kw-'));
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<html>app</html>');
    writeFileSync(join(dir, 'panel.html'), '<html>panel</html>');
    writeFileSync(join(dir, 'assets', 'a.css'), 'body{}');
    const a2 = await buildApp({ ...ctx, cfg: { ...ctx.cfg, WEB_DIR: dir } });
    const css = await a2.inject({ method: 'GET', url: '/app/assets/a.css' });
    expect(css.statusCode).toBe(200);
    expect(css.headers['content-type']).toContain('text/css');
    expect(css.headers['cache-control']).toContain('immutable');
    expect((await a2.inject({ method: 'GET', url: '/app/' })).body).toContain('app');
    const pn = await a2.inject({ method: 'GET', url: '/panel/' });
    expect(pn.body).toContain('panel');
    expect(pn.headers['x-frame-options']).toBe('DENY');
    await a2.close();
  });
});

describe('zavod paneli (alohida hisob)', () => {
  let cookie = '';
  const panel = (method: string, url: string, body?: unknown, extra: Record<string, string> = {}) => app.inject({
    method: method as 'GET', url: `/panel/api${url}`, payload: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-panel': '1', ...(cookie ? { cookie } : {}), ...extra },
  });
  let uid = 0;

  it('SMY hisob yaratadi; login band bo‘lsa 409', async () => {
    const r = await smy('POST', '/panel-users', { login: 'Zavod', name: 'Zavod egasi', password: 'Parol-12345', perms: { moderate: true } });
    expect(r.statusCode).toBe(200);
    uid = r.json().id;
    expect((await smy('POST', '/panel-users', { login: 'zavod', name: 'Boshqa', password: 'Parol-12345' })).statusCode).toBe(409);
    const list = (await smy('GET', '/panel-users')).json();
    expect(list.panelUrl).toBe('https://konkurs.example.uz/panel/');
    expect(list.items[0]).toMatchObject({ login: 'zavod', perms: { moderate: true, export: false }, disabled: false });
    expect(JSON.stringify(list)).not.toContain('password');
  });

  it('kirishsiz — 401; noto‘g‘ri parol — 401; CSRF sarlavhasiz — 403', async () => {
    expect((await panel('GET', '/status')).statusCode).toBe(401);
    expect((await panel('POST', '/login', { login: 'zavod', password: 'xato-parol' })).statusCode).toBe(401);
    expect((await panel('POST', '/login', { login: 'yoq', password: 'xato-parol' })).statusCode).toBe(401);
    expect((await panel('POST', '/login', { login: 'zavod', password: 'Parol-12345' }, { 'x-panel': '' })).statusCode).toBe(403);
  });

  it('kirish → ko‘rish va tasdiqlash; ruxsatsiz amallar 403; SMY bo‘limlari yo‘q', async () => {
    const r = await panel('POST', '/login', { login: 'ZAVOD', password: 'Parol-12345' });
    expect(r.statusCode).toBe(200);
    const sc = String(r.headers['set-cookie']);
    expect(sc).toContain('HttpOnly');
    expect(sc).toContain('SameSite=Strict');
    cookie = sc.split(';')[0]!;
    expect((await panel('GET', '/me')).json()).toMatchObject({ name: 'Zavod egasi', perms: { moderate: true } });
    expect((await panel('GET', '/status')).json().counts.active).toBeGreaterThanOrEqual(0);
    const list = (await panel('GET', '/participants')).json();
    expect(list.total).toBeGreaterThan(0);
    const id = list.items[0].id;
    expect((await panel('POST', `/participants/${id}/status`, { status: 'suspicious' })).statusCode).toBe(200);
    expect((await panel('POST', `/participants/${id}/status`, { status: 'active' })).statusCode).toBe(200);
    expect((await panel('GET', '/export.csv')).statusCode).toBe(403);
    expect((await panel('POST', '/draws', { title: 'X', count: 1 })).statusCode).toBe(404);
    expect((await panel('GET', '/broadcasts')).statusCode).toBe(403);
    for (const u of ['/settings', '/logs', '/panel-users', '/bot/webhook']) expect((await panel('GET', u)).statusCode).toBe(404);
    const logs = (await smy('GET', '/logs')).json().items as { actor: string; action: string }[];
    expect(logs.some((l) => l.actor === 'Zavod: Zavod egasi' && l.action === 'participant.status')).toBe(true);
  });

  it('SMY ruxsat bersa — Excel ochiladi', async () => {
    await smy('PUT', `/panel-users/${uid}`, { perms: { export: true } });
    expect((await panel('GET', '/export.csv')).statusCode).toBe(200);
  });

  it('SMY o‘chirsa yoki parolni almashtirsa — chiqarib yuboriladi', async () => {
    await smy('PUT', `/panel-users/${uid}`, { disabled: true });
    expect((await panel('GET', '/me')).statusCode).toBe(401);
    expect((await panel('POST', '/login', { login: 'zavod', password: 'Parol-12345' })).statusCode).toBe(403);
    await smy('PUT', `/panel-users/${uid}`, { disabled: false, password: 'Yangi-parol-777' });
    cookie = '';
    expect((await panel('POST', '/login', { login: 'zavod', password: 'Parol-12345' })).statusCode).toBe(401);
    expect((await panel('POST', '/login', { login: 'zavod', password: 'Yangi-parol-777' })).statusCode).toBe(200);
  });

  it('5 marta xato paroldan keyin qulflanadi', async () => {
    for (let i = 0; i < 5; i++) await panel('POST', '/login', { login: 'zavod', password: 'notogri-parol' });
    const r = await panel('POST', '/login', { login: 'zavod', password: 'Yangi-parol-777' });
    expect(r.statusCode).toBe(423);
    await smy('POST', `/panel-users/${uid}/logout`);
    expect((await panel('POST', '/login', { login: 'zavod', password: 'Yangi-parol-777' })).statusCode).toBe(200);
    expect((await smy('DELETE', `/panel-users/${uid}`)).statusCode).toBe(200);
  });
});
