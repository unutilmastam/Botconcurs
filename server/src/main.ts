import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { makeCtx } from './context.js';
import { createDb } from './db.js';
import { migrate } from './migrate.js';
import { housekeeping, processBroadcasts, processPhotos } from './worker.js';

const here = dirname(fileURLToPath(import.meta.url));
// build: dist/server.mjs yonida assets/ va migrations/ bo'ladi; dev: src/ dan bir pog'ona yuqori
const root = resolve(here, here.endsWith('src') ? '..' : '.');

// cPanel: maxfiy sozlamalar ilova papkasidagi .env faylida (repoda emas)
for (const f of [join(root, '.env'), join(process.cwd(), '.env')]) {
  if (existsSync(f)) { process.loadEnvFile(f); break; }
}
const cfg = loadConfig();
const app = Fastify({ logger: { level: cfg.NODE_ENV === 'production' ? 'info' : 'debug' }, trustProxy: true, bodyLimit: 1024 * 1024 });
const db = createDb(cfg.DATABASE_URL);
await migrate(db, join(root, 'migrations'));
const ctx = makeCtx({ ...cfg, WEB_DIR: cfg.WEB_DIR || join(root, 'web'), TMP_DIR: resolve(root, cfg.TMP_DIR) }, db, app.log, join(root, 'assets'));

let busy = false;
let again = false;
async function tick(): Promise<void> {
  if (busy) { again = true; return; }
  busy = true;
  try {
    do {
      again = false;
      const n = await processPhotos(ctx, 5);
      const m = await processBroadcasts(ctx);
      if (n === 5 || m > 0) again = true;
    } while (again);
  } catch (e) {
    app.log.error({ err: e instanceof Error ? e.message : String(e) }, 'navbat xatosi');
  } finally { busy = false; }
}
ctx.kick = () => { setImmediate(() => void tick()); };
if (cfg.WORKER === 'on') {
  setInterval(() => void tick(), 5_000).unref();
  setInterval(() => void housekeeping(ctx).catch(() => undefined), 3_600_000).unref();
}

await buildApp(ctx, app);
// cPanel (Passenger) PORT ni o'zi beradi
await app.listen({ port: cfg.PORT, host: cfg.HOST });

const stop = async () => { await app.close(); await db.end(); process.exit(0); };
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
