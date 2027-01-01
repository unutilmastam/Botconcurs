import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { Watermarker } from './image/process.js';
import { TicketMaker } from './image/ticket.js';
import { Settings } from './settings.js';
import { TgApi } from './telegram/api.js';

export type Ctx = {
  cfg: Config;
  db: Db;
  settings: Settings;
  assetsDir: string;
  wm: Watermarker;
  /** K17: chipta rasmi */
  ticket: TicketMaker;
  log: FastifyBaseLogger;
  /** Bot tokeni ulangan bo'lsa — Telegram klienti. */
  tg(): Promise<TgApi | null>;
  /** navbat ishchisini darhol uyg'otish */
  kick(): void;
};

export function makeCtx(cfg: Config, db: Db, log: FastifyBaseLogger, assetsDir: string): Ctx {
  const settings = new Settings(db, cfg.APP_SECRET);
  let cached: { token: string; api: TgApi } | null = null;
  const ctx: Ctx = {
    cfg, db, settings, log, assetsDir,
    wm: new Watermarker(assetsDir),
    ticket: new TicketMaker(assetsDir),
    async tg() {
      const { botToken } = await settings.secrets();
      if (!botToken) return null;
      if (!cached || cached.token !== botToken) cached = { token: botToken, api: new TgApi(cfg.TG_API_BASE, botToken) };
      return cached.api;
    },
    kick() { /* main.ts almashtiradi */ },
  };
  return ctx;
}

/** Telegram HTML uchun */
export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function audit(ctx: Ctx, actor: string | null, action: string, target: string | null, details?: unknown): Promise<void> {
  await ctx.db.query('INSERT INTO admin_logs (actor, action, target, details, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3))', [
    actor?.slice(0, 80) ?? null, action, target, details === undefined ? null : JSON.stringify(details).slice(0, 4000),
  ]);
}
