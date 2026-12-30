import bcrypt from 'bcryptjs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit } from '../context.js';
import { one, run } from '../db.js';
import { sha256, token } from '../lib/crypto.js';
import { RateLimit } from './limit.js';
import { parsePerms, register, type Perm, type Perms } from './smy.js';

/**
 * Zavod egasi paneli (`/panel/`): alohida hisob (login + parol), SMY Control yaratadi.
 * Faqat ko'rish va SMY ruxsat bergan amallar. SMY Control'ga hech qanday kirish yo'q.
 */
export const PANEL_PREFIX = '/panel/api';
const COOKIE = 'kp_s';
const SESSION_DAYS = 30;
const MAX_FAILS = 5;
const LOCK_MIN = 15;
// Mavjud bo'lmagan login uchun ham bcrypt vaqti sarflansin (login borligini bilib bo'lmasin)
const DUMMY_HASH = bcrypt.hashSync('dummy-password-konkurs', 10);

type PanelUser = { id: number; login: string; name: string; perms: Perms };
declare module 'fastify' { interface FastifyRequest { panelUser?: PanelUser } }

function readCookie(req: FastifyRequest, name: string): string | null {
  const h = req.headers.cookie;
  if (!h) return null;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function setCookie(reply: FastifyReply, ctx: Ctx, value: string, maxAge: number): void {
  const secure = ctx.cfg.PUBLIC_URL.startsWith('https://') ? '; Secure' : '';
  void reply.header('set-cookie', `${COOKIE}=${encodeURIComponent(value)}; Path=/panel; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`);
}

export function panelRoutes(app: FastifyInstance, ctx: Ctx): void {
  const ipLimit = new RateLimit(20, 15 * 60_000);

  app.register(async (r) => {
    r.addHook('onRequest', async (req, reply) => {
      void reply.header('cache-control', 'no-store');
      // CSRF: o'zgartiruvchi so'rovlar faqat panelning o'zidan (maxsus sarlavha + SameSite cookie)
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-panel'] !== '1') return reply.code(403).send({ error: 'forbidden' });
    });

    r.post('/login', async (req, reply) => {
      const ip = req.ip;
      if (!ipLimit.take(ip)) return reply.code(429).send({ error: 'too_many' });
      const b = z.object({ login: z.string().trim().toLowerCase().max(40), password: z.string().max(100) }).safeParse(req.body);
      if (!b.success) return reply.code(400).send({ error: 'invalid' });
      const u = await one<{ id: number; login: string; name: string; password_hash: string; perms: unknown; disabled: number; failed_count: number; locked_until: string | null }>(
        ctx.db, 'SELECT id, login, name, password_hash, perms, disabled, failed_count, locked_until FROM panel_users WHERE login = ?', [b.data.login]);
      if (u?.locked_until && new Date(u.locked_until).getTime() > Date.now()) {
        return reply.code(423).send({ error: 'locked', minutes: Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 60_000) });
      }
      const ok = await bcrypt.compare(b.data.password, u?.password_hash ?? DUMMY_HASH);
      if (!u || !ok) {
        if (u) {
          const fails = u.failed_count + 1;
          await run(ctx.db, `UPDATE panel_users SET failed_count = ?, locked_until = ${fails >= MAX_FAILS ? `UTC_TIMESTAMP(3) + INTERVAL ${LOCK_MIN} MINUTE` : 'NULL'} WHERE id = ?`,
            [fails >= MAX_FAILS ? 0 : fails, u.id]);
          if (fails >= MAX_FAILS) await audit(ctx, `Panel: ${u.login}`, 'panel.locked', u.login, { ip });
        }
        return reply.code(401).send({ error: 'bad_credentials' });
      }
      if (u.disabled) return reply.code(403).send({ error: 'disabled' });
      const t = token(32);
      await run(ctx.db, `INSERT INTO panel_sessions (token_hash, user_id, expires_at, created_at, last_seen_at, ip, ua)
        VALUES (?, ?, UTC_TIMESTAMP(3) + INTERVAL ${SESSION_DAYS} DAY, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), ?, ?)`,
        [sha256(t), u.id, ip, String(req.headers['user-agent'] ?? '').slice(0, 200)]);
      await run(ctx.db, 'UPDATE panel_users SET failed_count = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP(3), last_login_ip = ? WHERE id = ?', [ip, u.id]);
      await run(ctx.db, 'DELETE FROM panel_sessions WHERE expires_at < UTC_TIMESTAMP(3)');
      await audit(ctx, `Panel: ${u.name}`, 'panel.login', u.login, { ip });
      setCookie(reply, ctx, t, SESSION_DAYS * 86400);
      return { ok: true };
    });

    r.post('/logout', async (req, reply) => {
      const t = readCookie(req, COOKIE);
      if (t) await run(ctx.db, 'DELETE FROM panel_sessions WHERE token_hash = ?', [sha256(t)]);
      setCookie(reply, ctx, '', 0);
      return { ok: true };
    });

    // Himoyalangan qism
    r.register(async (p) => {
      p.addHook('preHandler', async (req, reply) => {
        const t = readCookie(req, COOKIE);
        if (!t || t.length > 100) return reply.code(401).send({ error: 'auth' });
        const s = await one<{ id: number; login: string; name: string; perms: unknown; last_seen_at: string }>(ctx.db,
          `SELECT u.id, u.login, u.name, u.perms, s.last_seen_at FROM panel_sessions s JOIN panel_users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP(3) AND u.disabled = 0`, [sha256(t)]);
        if (!s) { setCookie(reply, ctx, '', 0); return reply.code(401).send({ error: 'auth' }); }
        if (Date.now() - new Date(s.last_seen_at).getTime() > 10 * 60_000) {
          await run(ctx.db, 'UPDATE panel_sessions SET last_seen_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [sha256(t)]);
        }
        req.panelUser = { id: Number(s.id), login: s.login, name: s.name, perms: parsePerms(s.perms) };
        req.smyActor = `Zavod: ${s.name}`;
      });
      p.get('/me', async (req) => {
        const s = await ctx.settings.get();
        return { name: req.panelUser!.name, login: req.panelUser!.login, perms: req.panelUser!.perms, title: s.contestTitle };
      });
      const need = (perm: Perm) => ({
        preHandler: async (req: FastifyRequest, reply: FastifyReply) => {
          if (perm !== 'view' && !req.panelUser?.perms[perm]) return reply.code(403).send({ error: 'forbidden' });
        },
      });
      register(p, ctx, need, false);
    });
  }, { prefix: PANEL_PREFIX });
}
