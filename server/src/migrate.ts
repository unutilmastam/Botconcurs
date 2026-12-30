import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from './db.js';
import { all, run } from './db.js';

/** migrations/*.sql fayllarini tartib bilan bir marta bajaradi. */
export async function migrate(db: Db, dir: string): Promise<string[]> {
  await run(db, `CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME(3) NOT NULL)`);
  const done = new Set((await all<{ name: string }>(db, 'SELECT name FROM schema_migrations')).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = await readFile(join(dir, f), 'utf8');
    const parts = sql.split(/;\s*(?:\r?\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
    for (const p of parts) await run(db, p);
    await run(db, 'INSERT INTO schema_migrations (name, applied_at) VALUES (?, UTC_TIMESTAMP(3))', [f]);
    applied.push(f);
  }
  return applied;
}
