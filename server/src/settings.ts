import { z } from 'zod';
import type { Db } from './db.js';
import { all, run } from './db.js';
import { decrypt, encrypt, token } from './lib/crypto.js';

/** Admin paneldan o'zgartiriladigan sozlamalar. Bot tokeni shifrlangan holda saqlanadi. */
export const screenModes = ['reject', 'flag', 'off'] as const;

export const publicSettingsSchema = z.object({
  contestTitle: z.string().min(2).max(80),
  contestStart: z.string().datetime().nullable(),
  contestEnd: z.string().datetime().nullable(),
  welcomeText: z.string().min(2).max(1500),
  rulesText: z.string().min(2).max(3500),
  helpText: z.string().min(2).max(1500),
  successText: z.string().min(2).max(1000),
  closedText: z.string().min(2).max(1000),
  bannerFileId: z.string().max(255).nullable(),
  storageChannels: z.array(z.string().regex(/^-?\d{5,20}$|^@[A-Za-z0-9_]{5,32}$/)).max(10),
  adminChatId: z.string().regex(/^-?\d{3,20}$/).nullable(),
  screenMode: z.enum(screenModes),
  screenRejectAt: z.number().min(0).max(100),
  screenFlagAt: z.number().min(0).max(100),
  paused: z.boolean(),
  pausedText: z.string().min(2).max(1000),
  /** K9: AI (Gemini) bilan BARFF mahsulotini aniqlash. Kalit kiritilmaguncha ishlamaydi. */
  aiMode: z.enum(screenModes),
  aiModel: z.string().regex(/^[a-z0-9.-]{3,60}$/),
  aiMinConfidence: z.number().min(0.3).max(0.95),
  aiHint: z.string().max(600),
  notBarffText: z.string().min(2).max(500),
  /** K15: obuna shartlari. Telegram — @kanal (bot kanalga admin qilinsa, obuna tekshiriladi). */
  subTelegram: z.string().regex(/^@[A-Za-z0-9_]{5,32}$/).nullable(),
  /** Instagram / YouTube — havola (tekshirib bo'lmaydi: mijoz «Obuna bo'ldim» ni bosadi). */
  subInstagram: z.string().url().max(255).regex(/^https:\/\/(www\.)?instagram\.com\//).nullable(),
  subYoutube: z.string().url().max(255).regex(/^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be)\//).nullable(),
  subText: z.string().min(2).max(1500),
});
export type PublicSettings = z.infer<typeof publicSettingsSchema>;

export const DEFAULTS: PublicSettings = {
  contestTitle: 'BARFF Grand Giveaway',
  contestStart: null,
  contestEnd: null,
  welcomeText:
    "Assalomu alaykum, {name}!\n\nBARFF sharbatini xarid qiling, uni bot orqali <b>jonli rasmga</b> oling va katta sovg'alar o'yinida qatnashing.\n\nQatnashish uchun «Konkursda qatnashish» tugmasini bosing.",
  rulesText:
    "<b>Konkurs qoidalari</b>\n\n1. BARFF mahsulotini xarid qiling.\n2. Botda ism va telefon raqamingizni yuboring.\n3. «Rasmga olish» tugmasi orqali mahsulotni jonli rasmga tushiring.\n4. Har bir ishtirokchi faqat bir marta qatnashadi.\n5. Ekrandan yoki boshqa rasm ustidan olingan rasmlar qabul qilinmaydi.\n6. G'oliblar konkurs oxirida shu botda e'lon qilinadi.",
  helpText: "Savol bo'lsa, shu yerga yozing — tez orada javob beramiz.",
  successText: "Raqamni saqlab qo'ying. G'oliblar konkurs oxirida shu botda e'lon qilinadi.",
  closedText: 'Konkurs hozir faol emas. Yangiliklarni shu botda kuzatib boring.',
  bannerFileId: null,
  storageChannels: [],
  adminChatId: null,
  screenMode: 'reject',
  screenRejectAt: 60,
  screenFlagAt: 35,
  paused: false,
  pausedText: 'Konkurs vaqtincha to‘xtatilgan. Tez orada davom etadi.',
  aiMode: 'reject',
  aiModel: 'gemini-2.5-flash',
  aiMinConfidence: 0.6,
  aiHint: '',
  notBarffText: "Rasmda BARFF mahsuloti topilmadi. Faqat BARFF mahsulotini rasmga oling: shisha va yorliq aniq ko'rinsin.",
  subTelegram: null,
  subInstagram: null,
  subYoutube: null,
  subText: "Konkursda qatnashish uchun quyidagi sahifalarimizga obuna bo'ling, so'ng «Obuna bo'ldim» tugmasini bosing.",
};

export type BotSecrets = { botToken: string | null; botUsername: string | null; webhookSecret: string; aiKey: string | null };

export class Settings {
  private cache: { pub: PublicSettings; sec: BotSecrets; at: number } | null = null;
  constructor(private db: Db, private secret: string) {}

  invalidate(): void { this.cache = null; }

  private async load(): Promise<{ pub: PublicSettings; sec: BotSecrets }> {
    if (this.cache && Date.now() - this.cache.at < 10_000) return this.cache;
    const rows = await all<{ k: string; v: string }>(this.db, 'SELECT k, v FROM settings');
    const raw: Record<string, unknown> = {};
    for (const r of rows) { try { raw[r.k] = JSON.parse(r.v); } catch { /* buzilgan qiymat — standart */ } }
    const pub = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS) as (keyof PublicSettings)[]) {
      if (k in raw) {
        const one = publicSettingsSchema.shape[k].safeParse(raw[k]);
        if (one.success) (pub as Record<string, unknown>)[k] = one.data;
      }
    }
    let botToken: string | null = null;
    if (typeof raw.botTokenBox === 'string') { try { botToken = decrypt(raw.botTokenBox, this.secret); } catch { botToken = null; } }
    let webhookSecret = typeof raw.webhookSecret === 'string' ? raw.webhookSecret : '';
    if (!webhookSecret) { webhookSecret = token(24); await this.put('webhookSecret', webhookSecret); }
    let aiKey: string | null = null;
    if (typeof raw.aiKeyBox === 'string') { try { aiKey = decrypt(raw.aiKeyBox, this.secret); } catch { aiKey = null; } }
    const sec: BotSecrets = { botToken, botUsername: typeof raw.botUsername === 'string' ? raw.botUsername : null, webhookSecret, aiKey };
    this.cache = { pub, sec, at: Date.now() };
    return this.cache;
  }

  async get(): Promise<PublicSettings> { return (await this.load()).pub; }
  async secrets(): Promise<BotSecrets> { return (await this.load()).sec; }

  private async put(k: string, v: unknown): Promise<void> {
    await run(this.db, 'REPLACE INTO settings (k, v, updated_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [k, JSON.stringify(v)]);
  }

  async update(patch: Partial<PublicSettings>): Promise<PublicSettings> {
    const cur = await this.get();
    const next = publicSettingsSchema.parse({ ...cur, ...patch });
    for (const k of Object.keys(patch) as (keyof PublicSettings)[]) await this.put(k, next[k]);
    this.invalidate();
    return next;
  }

  async setBot(tokenValue: string | null, username: string | null): Promise<void> {
    if (tokenValue) await this.put('botTokenBox', encrypt(tokenValue, this.secret));
    else await run(this.db, "DELETE FROM settings WHERE k IN ('botTokenBox','botUsername')");
    if (username) await this.put('botUsername', username);
    this.invalidate();
  }

  /** Gemini kaliti: shifrlab saqlanadi, hech qachon qaytarilmaydi. null — o'chirish. */
  async setAiKey(key: string | null): Promise<void> {
    if (key) await this.put('aiKeyBox', encrypt(key, this.secret));
    else await run(this.db, "DELETE FROM settings WHERE k = 'aiKeyBox'");
    this.invalidate();
  }

  async rotateWebhookSecret(): Promise<string> {
    const s = token(24);
    await this.put('webhookSecret', s);
    this.invalidate();
    return s;
  }
}

/** Konkurs hozir qabul qilyaptimi */
export function contestOpen(s: PublicSettings, now = new Date()): 'open' | 'before' | 'after' | 'paused' {
  if (s.paused) return 'paused';
  if (s.contestStart && now < new Date(s.contestStart)) return 'before';
  if (s.contestEnd && now > new Date(s.contestEnd)) return 'after';
  return 'open';
}
