import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Ctx } from '../context.js';
import { appState, checkPhoto, confirmSubs, issueCaptureToken, submitPhoto } from '../participation.js';
import { MAX_UPLOAD_BYTES } from '../image/process.js';
import { validateInitData } from '../telegram/initdata.js';
import { upsertUser } from '../users.js';
import { RateLimit } from './limit.js';

const perUser = new RateLimit(40, 60_000);
const perIpUpload = new RateLimit(20, 60_000);

/** Mini App API: har so'rov Telegram initData imzosi bilan (sarlavha `X-Init-Data`). */
export function appRoutes(app: FastifyInstance, ctx: Ctx): void {
  app.addContentTypeParser('image/jpeg', { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES }, (_req, body, done) => done(null, body));

  const auth = async (req: FastifyRequest) => {
    const raw = req.headers['x-init-data'];
    const { botToken } = await ctx.settings.secrets();
    if (typeof raw !== 'string' || !botToken) return null;
    const tgUser = validateInitData(raw, botToken);
    if (!tgUser) return null;
    if (!perUser.take(String(tgUser.id))) return 'limited' as const;
    return upsertUser(ctx.db, tgUser);
  };

  app.get('/api/app/me', async (req, reply) => {
    const u = await auth(req);
    if (u === 'limited') return reply.code(429).send({ error: 'too_many' });
    if (!u) return reply.code(401).send({ error: 'auth' });
    return appState(ctx, u);
  });

  app.post('/api/app/capture-token', async (req, reply) => {
    const u = await auth(req);
    if (u === 'limited') return reply.code(429).send({ error: 'too_many' });
    if (!u) return reply.code(401).send({ error: 'auth' });
    const st = await appState(ctx, u);
    if (st.status !== 'ready') return reply.code(409).send({ error: st.status });
    const t = await issueCaptureToken(ctx, u);
    if (!t) return reply.code(429).send({ error: 'too_many' });
    return { token: t };
  });

  /** K14: yuborishdan oldin tekshirish ("Surat tekshirilmoqda"). Ro'yxatga olmaydi. */
  app.post('/api/app/check', { bodyLimit: MAX_UPLOAD_BYTES }, async (req, reply) => {
    if (!perIpUpload.take(req.ip)) return reply.code(429).send({ error: 'too_many' });
    const u = await auth(req);
    if (u === 'limited') return reply.code(429).send({ error: 'too_many' });
    if (!u) return reply.code(401).send({ error: 'auth' });
    if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: 'bad_type' });
    const tok = req.headers['x-capture-token'];
    const r = await checkPhoto(ctx, u, typeof tok === 'string' ? tok : '', req.body);
    if (r.ok) return { ok: true };
    const status = r.error === 'already' ? 409 : r.error === 'too_many' ? 429 : r.error === 'token' ? 403 : 422;
    return reply.code(status).send({ error: r.error, code: r.code, message: r.message });
  });

  app.post('/api/app/photo', { bodyLimit: MAX_UPLOAD_BYTES }, async (req, reply) => {
    if (!perIpUpload.take(req.ip)) return reply.code(429).send({ error: 'too_many' });
    const u = await auth(req);
    if (u === 'limited') return reply.code(429).send({ error: 'too_many' });
    if (!u) return reply.code(401).send({ error: 'auth' });
    if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: 'bad_type' });
    const tok = req.headers['x-capture-token'];
    const r = await submitPhoto(ctx, u, typeof tok === 'string' ? tok : '', req.body);
    // K17: obuna kerak bo'lsa — raqam chipta bilan keyin beriladi
    if (r.ok) return r.subscribe ? { code: null, createdAt: r.createdAt, subscribe: { links: r.subscribe, text: r.subText } } : { code: r.code, createdAt: r.createdAt, subscribe: null };
    const status = r.error === 'already' ? 409 : r.error === 'too_many' ? 429 : r.error === 'token' ? 403 : 422;
    return reply.code(status).send({ error: r.error, code: r.code, message: r.message });
  });

  /** K17: «Obuna bo'ldim» — tekshirib, chiptani botga yuboradi. */
  app.post('/api/app/subscribed', async (req, reply) => {
    const u = await auth(req);
    if (u === 'limited') return reply.code(429).send({ error: 'too_many' });
    if (!u) return reply.code(401).send({ error: 'auth' });
    const r = await confirmSubs(ctx, u);
    if (!r.ok) return reply.code(409).send({ error: r.error, channel: r.channel });
    return { code: r.code, createdAt: r.createdAt };
  });
}
