// Server yig'ish: bitta dist/server.mjs (npm install serverda kerak emas) + assets + migrations + web.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const version = process.env.APP_VERSION ?? new Date().toISOString().slice(0, 16);

await build({
  entryPoints: [join(here, 'src/main.ts')],
  outfile: join(out, 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  minify: true,
  sourcemap: false,
  legalComments: 'linked',
  // ESM ichida require kerak bo'lgan CJS kutubxonalar uchun
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  define: { 'process.env.APP_VERSION_BUILD': JSON.stringify(version) },
  logLevel: 'warning',
});
cpSync(join(here, 'assets'), join(out, 'assets'), { recursive: true });
cpSync(join(here, 'migrations'), join(out, 'migrations'), { recursive: true });
const web = join(here, '../web/dist');
if (existsSync(web)) cpSync(web, join(out, 'web'), { recursive: true });
// cPanel "Setup Node.js App" CommonJS kirish faylini kutadi
writeFileSync(join(out, 'app.cjs'), "import('./server.mjs').catch((e) => { console.error(e); process.exit(1); });\n");
writeFileSync(join(out, 'package.json'), JSON.stringify({ name: 'barff-konkurs', private: true, version: '1.0.0', main: 'app.cjs' }, null, 2));
writeFileSync(join(out, 'VERSION'), version + '\n');
console.log('dist tayyor:', version);
