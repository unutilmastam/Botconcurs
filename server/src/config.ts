import { z } from 'zod';

/** Muhit o'zgaruvchilari. Maxfiy qiymatlar faqat serverdagi .env da (repoda yo'q). */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  /** raqam yoki Passenger bergan unix socket yo'li */
  PORT: z.string().trim().min(1).default('3000'),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().min(1),
  /** kamida 32 belgi: sozlamalarni (bot tokeni) shifrlash va sessiyalar uchun */
  APP_SECRET: z.string().min(32),
  /** Mini App va admin ochiladigan manzil, masalan https://konkurs.barff.uz */
  PUBLIC_URL: z.string().url().transform((u) => u.replace(/\/+$/, '')),
  /** vaqtinchalik rasmlar papkasi (public_html dan tashqarida) */
  TMP_DIR: z.string().default('.tmp'),
  /**
   * SMY Control boshqaruv kaliti: SMY'dagi "Konkurs" oynasi shu kalit bilan imzolangan so'rov yuboradi.
   * Ikkala tomonda bir xil (SMY'da — oynaning sozlamasida, shifrlangan). Repoda emas.
   */
  SMY_KEY: z.string().min(32),
  /** sinov uchun Telegram API manzilini almashtirish mumkin */
  TG_API_BASE: z.string().url().default('https://api.telegram.org'),
  /** sinov uchun Gemini API manzilini almashtirish mumkin */
  GEMINI_API_BASE: z.string().url().default('https://generativelanguage.googleapis.com'),
  /** navbat ishchisi ichki taymer bilan ishlasinmi (testda o'chiriladi) */
  WORKER: z.enum(['on', 'off']).default('on'),
  WEB_DIR: z.string().default(''),
  APP_VERSION: z.string().default(process.env.APP_VERSION_BUILD ?? 'dev'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Sozlama xatosi (.env): ${msg}`);
  }
  return r.data;
}
