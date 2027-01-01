import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from './context.js';
import { audit, esc } from './context.js';
import { all, one, run } from './db.js';
import type { TgApi } from './telegram/api.js';

/**
 * K14: konkurs sovg'alari. Rasm bazada saqlanadi (kichraytirilgan JPEG); botga birinchi yuborilganda
 * Telegram file_id eslab qolinadi — keyingi safar qayta yuklanmaydi.
 */
export const MAX_PRIZES = 10;
const MAX_SIDE = 1280;

const n = (v: unknown): number => Number(v ?? 0);
const titleSchema = z.string().trim().min(2).max(120);
const descSchema = z.string().trim().max(500).nullable();
const imageSchema = z.string().min(100).max(9_000_000);

async function toJpeg(base64: string): Promise<Buffer | null> {
  try {
    const buf = Buffer.from(base64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    const isImg = (buf[0] === 0xff && buf[1] === 0xd8) || (buf[0] === 0x89 && buf[1] === 0x50) || buf.subarray(8, 12).toString() === 'WEBP';
    if (!isImg) return null;
    const { Jimp } = await import('jimp');
    const img = await Jimp.read(buf);
    const { width: w, height: h } = img.bitmap;
    if (w < 64 || h < 64) return null;
    if (Math.max(w, h) > MAX_SIDE) { if (w >= h) img.resize({ w: MAX_SIDE }); else img.resize({ h: MAX_SIDE }); }
    return await img.getBuffer('image/jpeg', { quality: 85 });
  } catch { return null; }
}

type PrizeRow = { id: number; title: string; description: string | null; sort: number; created_at: unknown; updated_at: unknown };
const view = (x: PrizeRow) => ({ id: n(x.id), title: x.title, description: x.description ?? null, sort: n(x.sort), createdAt: x.created_at, updatedAt: x.updated_at });

export function listPrizes(ctx: Ctx) {
  return all<PrizeRow>(ctx.db, 'SELECT id, title, description, sort, created_at, updated_at FROM prizes ORDER BY sort, id LIMIT ?', [MAX_PRIZES]);
}

/** SMY (va u orqali BARFF admin) uchun boshqaruv yo'llari. */
export function prizeRoutes(r: FastifyInstance, ctx: Ctx): void {
  r.get('/prizes', async () => ({ items: (await listPrizes(ctx)).map(view), max: MAX_PRIZES }));

  r.get('/prizes/:id/image', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const p = await one<{ image: Buffer }>(ctx.db, 'SELECT image FROM prizes WHERE id = ?', [id]);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=300').send(p.image);
  });

  r.post('/prizes', { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    const b = z.object({ title: titleSchema, description: descSchema.default(null), imageBase64: imageSchema }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'invalid' });
    const cnt = n((await one(ctx.db, 'SELECT COUNT(*) AS n FROM prizes'))?.n);
    if (cnt >= MAX_PRIZES) return reply.code(409).send({ error: 'limit', max: MAX_PRIZES });
    const jpeg = await toJpeg(b.data.imageBase64);
    if (!jpeg) return reply.code(400).send({ error: 'image' });
    const sort = n((await one(ctx.db, 'SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM prizes'))?.n);
    const res = await run(ctx.db, 'INSERT INTO prizes (title, description, image, sort, created_at, updated_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))',
      [b.data.title, b.data.description || null, jpeg, sort]);
    await audit(ctx, req.smyActor ?? null, 'prize.create', String(res.insertId), { title: b.data.title });
    return { id: res.insertId };
  });

  r.put('/prizes/:id', { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ title: titleSchema.optional(), description: descSchema.optional(), imageBase64: imageSchema.optional(), sort: z.number().int().min(0).max(1000).optional() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'invalid' });
    if (!(await one(ctx.db, 'SELECT id FROM prizes WHERE id = ?', [id]))) return reply.code(404).send({ error: 'not_found' });
    const sets: string[] = [];
    const params: unknown[] = [];
    if (b.data.title !== undefined) { sets.push('title = ?'); params.push(b.data.title); }
    if (b.data.description !== undefined) { sets.push('description = ?'); params.push(b.data.description || null); }
    if (b.data.sort !== undefined) { sets.push('sort = ?'); params.push(b.data.sort); }
    if (b.data.imageBase64 !== undefined) {
      const jpeg = await toJpeg(b.data.imageBase64);
      if (!jpeg) return reply.code(400).send({ error: 'image' });
      sets.push('image = ?', 'tg_file_id = NULL');
      params.push(jpeg);
    }
    if (sets.length) await run(ctx.db, `UPDATE prizes SET ${sets.join(', ')}, updated_at = UTC_TIMESTAMP(3) WHERE id = ?`, [...params, id]);
    await audit(ctx, req.smyActor ?? null, 'prize.update', String(id), { fields: Object.keys(b.data).filter((k) => k !== 'imageBase64'), image: !!b.data.imageBase64 });
    return { ok: true };
  });

  r.delete('/prizes/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const p = await one<{ title: string }>(ctx.db, 'SELECT title FROM prizes WHERE id = ?', [id]);
    if (!p) return reply.code(404).send({ error: 'not_found' });
    await run(ctx.db, 'DELETE FROM prizes WHERE id = ?', [id]);
    await audit(ctx, req.smyActor ?? null, 'prize.delete', String(id), { title: p.title });
    return { ok: true };
  });
}

/** Botda sovg'alarni ko'rsatish. Sovg'a yo'q bo'lsa — false. */
export async function sendPrizes(ctx: Ctx, tg: TgApi, chatId: number, header: string, markup?: unknown, onHeader?: (id?: number) => unknown): Promise<boolean> {
  const rows = await all<{ id: number; title: string; description: string | null; tg_file_id: string | null }>(ctx.db,
    'SELECT id, title, description, tg_file_id FROM prizes ORDER BY sort, id LIMIT ?', [MAX_PRIZES]);
  if (!rows.length) return false;
  const h = await tg.call<{ message_id?: number }>('sendMessage', { chat_id: chatId, text: header, parse_mode: 'HTML', ...(markup ? { reply_markup: markup } : {}) });
  // sarlavha matni tozalanadi, sovg'a rasmlari suhbatda qoladi
  await onHeader?.(h?.message_id);
  for (const p of rows) {
    const caption = `<b>${esc(p.title)}</b>${p.description ? `\n${esc(p.description)}` : ''}`.slice(0, 1024);
    try {
      if (p.tg_file_id) {
        await tg.call('sendPhoto', { chat_id: chatId, photo: p.tg_file_id, caption, parse_mode: 'HTML' });
        continue;
      }
    } catch { /* file_id eskirgan — qayta yuklanadi */ }
    const img = await one<{ image: Buffer }>(ctx.db, 'SELECT image FROM prizes WHERE id = ?', [p.id]);
    if (!img) continue;
    const m = await tg.sendPhotoFile(chatId, img.image, caption).catch(() => null);
    const fid = m?.photo?.[m.photo.length - 1]?.file_id;
    if (fid) await run(ctx.db, 'UPDATE prizes SET tg_file_id = ? WHERE id = ?', [fid, p.id]);
  }
  return true;
}
