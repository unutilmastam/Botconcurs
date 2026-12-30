import type { FastifyInstance } from 'fastify';
import { handleUpdate, type Update } from '../bot/handler.js';
import type { Ctx } from '../context.js';
import { safeEqual } from '../lib/crypto.js';

const seen = new Set<number>();

/** POST /tg/webhook — Telegram faqat sozlangan maxfiy sarlavha bilan keladi. */
export function webhookRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.post('/tg/webhook', { bodyLimit: 256 * 1024 }, async (req, reply) => {
    const { webhookSecret } = await ctx.settings.secrets();
    const got = req.headers['x-telegram-bot-api-secret-token'];
    if (typeof got !== 'string' || !safeEqual(got, webhookSecret)) return reply.code(401).send({ ok: false });
    const u = req.body as Update;
    if (!u || typeof u.update_id !== 'number') return { ok: true };
    if (seen.has(u.update_id)) return { ok: true };
    seen.add(u.update_id);
    if (seen.size > 5000) seen.clear();
    const tg = await ctx.tg();
    if (!tg) return { ok: true };
    try { await handleUpdate(ctx, tg, u); } catch (e) {
      req.log.error({ err: e instanceof Error ? e.message : String(e) }, 'bot: xato');
    }
    return { ok: true };
  });
}
