import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Ctx } from './context.js';
import { appRoutes } from './routes/app.js';
import { smyRoutes } from './routes/smy.js';
import { webhookRoutes } from './routes/webhook.js';
import { ZodError } from 'zod';

/** Fastify ilovasi (testlarda ham shu ishlatiladi). */
export async function buildApp(ctx: Ctx, app: FastifyInstance = Fastify({ logger: false, trustProxy: true, bodyLimit: 1024 * 1024 })): Promise<FastifyInstance> {
  // JSON: imzo tekshiruvi uchun asl matn ham saqlanadi
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 8 * 1024 * 1024 }, (req, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    req.rawBody = text;
    if (!text) { done(null, {}); return; }
    try { done(null, JSON.parse(text)); } catch { const e = new Error('JSON noto‘g‘ri') as Error & { statusCode: number }; e.statusCode = 400; done(e, undefined); }
  });
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
  });
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'invalid', issues: err.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) });
    const code = (err as { statusCode?: number }).statusCode ?? 500;
    if (code >= 500) req.log.error({ err: err instanceof Error ? err.message : String(err) }, 'server xatosi');
    return reply.code(code).send({ error: code === 413 ? 'too_big' : code >= 500 ? 'server' : 'bad_request' });
  });

  app.get('/health', async () => ({ ok: true, version: ctx.cfg.APP_VERSION }));
  webhookRoutes(app, ctx);
  appRoutes(app, ctx);
  smyRoutes(app, ctx);

  const web = ctx.cfg.WEB_DIR;
  if (web && existsSync(join(web, 'index.html'))) {
    await app.register(fastifyStatic, { root: web, prefix: '/app/', index: ['index.html'], maxAge: '1h',
      setHeaders(res, path) {
        const r = res as unknown as { setHeader(k: string, v: string): void };
        if (path.endsWith('.html')) r.setHeader('cache-control', 'no-cache');
        else if (path.includes('/assets/')) r.setHeader('cache-control', 'public, max-age=31536000, immutable');
      } });
    app.get('/app', (_req, reply) => reply.redirect('/app/'));
  }
  app.get('/', async (_req, reply) => reply.type('text/plain; charset=utf-8').send('BARFF konkurs'));
  return app;
}
