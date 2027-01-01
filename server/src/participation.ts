import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Ctx } from './context.js';
import { one, run, tx } from './db.js';
import { analyze, ImageError } from './image/process.js';
import { checkProduct, decide, type ProductVerdict } from './image/product.js';
import { sha256, token } from './lib/crypto.js';
import { participantCode } from './lib/phone.js';
import { contestOpen } from './settings.js';
import type { UserRow } from './users.js';
import { participantOf } from './users.js';
import { markSubs, subsConfigured, subsLinks, subsOk, tgMember, type SubLink } from './subs.js';
import { sendTicket } from './ticket.js';

export type AppState =
  | { status: 'not_registered' | 'closed' | 'paused' | 'banned'; title: string; message?: string }
  | { status: 'subscribe'; title: string; name: string; message: string; links: SubLink[] }
  | { status: 'ready'; title: string; name: string }
  | { status: 'participant'; title: string; name: string; code: string; createdAt: string; cancelled: boolean };

export async function appState(ctx: Ctx, user: UserRow | null): Promise<AppState> {
  const s = await ctx.settings.get();
  const title = s.contestTitle;
  if (!user || !user.registered_at || !user.phone) return { status: 'not_registered', title };
  if (user.banned) return { status: 'banned', title };
  const p = await participantOf(ctx.db, user.id);
  // K17: rasm yuborilgan, lekin obuna bo'lmagan — chipta (raqam) obunadan keyin
  if (p && p.status !== 'cancelled' && !p.ticket_sent_at && !(await subsOk(ctx, s, user)))
    return { status: 'subscribe', title, name: user.full_name ?? '', message: s.subText, links: subsLinks(s) };
  if (p) return { status: 'participant', title, name: user.full_name ?? '', code: p.code, createdAt: new Date(p.created_at).toISOString(), cancelled: p.status === 'cancelled' };
  const open = contestOpen(s);
  if (open === 'paused') return { status: 'paused', title, message: s.pausedText };
  if (open !== 'open') return { status: 'closed', title, message: s.closedText };
  return { status: 'ready', title, name: user.full_name ?? '' };
}

/** Kamera ochilganda — bir martalik, 5 daqiqalik ruxsat. Galereyadan "to'g'ridan-to'g'ri" yuklashni qiyinlashtiradi. */
export async function issueCaptureToken(ctx: Ctx, user: UserRow): Promise<string | null> {
  const recent = await one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM capture_tokens WHERE user_id = ? AND created_at > UTC_TIMESTAMP(3) - INTERVAL 1 HOUR', [user.id]);
  if ((recent?.n ?? 0) >= 30) return null;
  const t = token(24);
  await run(ctx.db, 'INSERT INTO capture_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, UTC_TIMESTAMP(3) + INTERVAL 5 MINUTE, UTC_TIMESTAMP(3))', [sha256(t), user.id]);
  return t;
}

export type SubmitResult =
  | { ok: true; code: string; createdAt: string; suspicious: boolean; subscribe: SubLink[] | null; subText: string }
  | { ok: false; error: 'not_registered' | 'closed' | 'paused' | 'banned' | 'subscribe' | 'token' | 'already' | 'screen' | 'not_barff' | 'duplicate' | 'too_many' | ImageError['code']; code?: string; message?: string };

type Inspected = { analyzed: Awaited<ReturnType<typeof analyze>>; score: number; suspicious: boolean; digest: string; ai: ProductVerdict | null; aiUsed: boolean };
type Fail = Extract<SubmitResult, { ok: false }>;

/** K14: tekshirilgan rasm natijasi (AI qayta chaqirilmasin) — 10 daqiqa, foydalanuvchi + rasm xeshi bo'yicha. */
const checked = new Map<string, { at: number; ai: ProductVerdict | null; aiUsed: boolean }>();
const CHECK_TTL = 10 * 60_000;
const checkKey = (userId: number, digest: string) => `${userId}:${digest}`;

async function reject(ctx: Ctx, userId: number, reason: string, score: number | null): Promise<void> {
  await run(ctx.db, 'INSERT INTO photo_rejections (user_id, reason, score, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [userId, reason, score]);
}

/** Rasmni tekshiradi (ro'yxatga olmaydi). Rad etilsa — sabab bilan. */
async function inspect(ctx: Ctx, user: UserRow, body: Buffer): Promise<Inspected | Fail> {
  let analyzed;
  try { analyzed = await analyze(body); } catch (e) {
    if (e instanceof ImageError) { await reject(ctx, user.id, e.code, null); return { ok: false, error: e.code }; }
    throw e;
  }
  const s = await ctx.settings.get();
  const score = analyzed.score;
  if (s.screenMode === 'reject' && score >= s.screenRejectAt) { await reject(ctx, user.id, 'screen', score); return { ok: false, error: 'screen' }; }
  let suspicious = s.screenMode !== 'off' && score >= s.screenFlagAt;
  const digest = sha256(body);
  if (await one(ctx.db, 'SELECT id FROM photos WHERE sha256 = ?', [digest])) return { ok: false, error: 'duplicate' };

  // K9: BARFF mahsuloti bormi (AI). Kalit yo'q yoki o'chirilgan bo'lsa — o'tkaziladi.
  let ai: ProductVerdict | null = null;
  const { aiKey } = await ctx.settings.secrets();
  const aiUsed = !!aiKey && s.aiMode !== 'off';
  if (aiKey && aiUsed) {
    const key = checkKey(user.id, digest);
    const hit = checked.get(key);
    if (hit && Date.now() - hit.at < CHECK_TTL && hit.aiUsed) ai = hit.ai;
    else {
      const small = analyzed.img.clone();
      const { width: w0, height: h0 } = small.bitmap;
      if (Math.max(w0, h0) > 1024) { if (w0 >= h0) small.resize({ w: 1024 }); else small.resize({ h: 1024 }); }
      ai = await checkProduct({ base: ctx.cfg.GEMINI_API_BASE, key: aiKey, model: s.aiModel, hint: s.aiHint, assetsDir: ctx.assetsDir,
        jpeg: await small.getBuffer('image/jpeg', { quality: 82 }) });
    }
    const d = decide(s.aiMode, s.aiMinConfidence, ai);
    if (d === 'reject_screen') { await reject(ctx, user.id, 'screen', null); return { ok: false, error: 'screen' }; }
    if (d === 'reject') { await reject(ctx, user.id, 'not_barff', ai ? ai.confidence * 100 : null); return { ok: false, error: 'not_barff', message: s.notBarffText }; }
    if (d === 'flag') suspicious = true;
  }
  return { analyzed, score, suspicious, digest, ai, aiUsed };
}

async function guard(ctx: Ctx, user: UserRow): Promise<Fail | null> {
  const st = await appState(ctx, user);
  if (st.status === 'participant') return { ok: false, error: 'already', code: st.code };
  if (st.status === 'subscribe') return { ok: false, error: 'already' };
  if (st.status !== 'ready') return { ok: false, error: st.status };
  const rej = await one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM photo_rejections WHERE user_id = ? AND created_at > UTC_TIMESTAMP(3) - INTERVAL 1 HOUR', [user.id]);
  if ((rej?.n ?? 0) >= 15) return { ok: false, error: 'too_many' };
  return null;
}

const validToken = async (ctx: Ctx, user: UserRow, captureToken: string) =>
  !!(await one(ctx.db, 'SELECT token_hash FROM capture_tokens WHERE token_hash = ? AND user_id = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)', [sha256(captureToken || '-'), user.id]));

/**
 * K14: "Tekshirish" — rasm yuborilishidan oldin. Kamera ruxsati ishlatilmaydi (yuborishda ishlatiladi).
 * O'tsa — natija eslab qolinadi, yuborishda AI qayta chaqirilmaydi.
 */
export async function checkPhoto(ctx: Ctx, user: UserRow, captureToken: string, body: Buffer): Promise<{ ok: true; suspicious: boolean } | Fail> {
  const g = await guard(ctx, user);
  if (g) return g;
  if (!(await validToken(ctx, user, captureToken))) return { ok: false, error: 'token' };
  const r = await inspect(ctx, user, body);
  if ('ok' in r) return r;
  const now = Date.now();
  for (const [k, v] of checked) if (now - v.at > CHECK_TTL) checked.delete(k);
  if (checked.size > 5000) checked.clear();
  checked.set(checkKey(user.id, r.digest), { at: now, ai: r.ai, aiUsed: r.aiUsed });
  return { ok: true, suspicious: r.suspicious };
}

export async function submitPhoto(ctx: Ctx, user: UserRow, captureToken: string, body: Buffer): Promise<SubmitResult> {
  const g = await guard(ctx, user);
  if (g) return g;

  // bir martalik kamera ruxsati
  const used = await run(ctx.db, 'UPDATE capture_tokens SET used_at = UTC_TIMESTAMP(3) WHERE token_hash = ? AND user_id = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)',
    [sha256(captureToken || '-'), user.id]);
  if (used.affectedRows !== 1) return { ok: false, error: 'token' };

  const r = await inspect(ctx, user, body);
  if ('ok' in r) return r;
  checked.delete(checkKey(user.id, r.digest));
  const { analyzed, score, suspicious, digest, ai } = r;
  const { aiKey } = await ctx.settings.secrets();
  const s = await ctx.settings.get();
  const aiCols = ai ? [ai.screen ? 'screen' : ai.verdict, ai.confidence, (ai.poor ? `Sifatsiz rasm. ${ai.reason}` : ai.reason).slice(0, 200) || null] : aiKey && s.aiMode !== 'off' ? ['error', null, 'AI tekshira olmadi'] : [null, null, null];

  // asl rasm (kichraytirilgan) — vaqtincha; belgi va Telegramga saqlash navbatda
  const dir = ctx.cfg.TMP_DIR;
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${token(12)}.jpg`);
  const jpeg = await analyzed.img.getBuffer('image/jpeg', { quality: 90 });
  await writeFile(file, jpeg, { mode: 0o600 });
  const { width, height } = analyzed.img.bitmap;

  try {
    const out = await tx(ctx.db, async (c) => {
      const exists = await one<{ code: string }>(c, 'SELECT code FROM participants WHERE user_id = ? FOR UPDATE', [user.id]);
      if (exists) return { already: exists.code } as const;
      const cnt = await one<{ value: number }>(c, "SELECT value FROM counters WHERE name = 'participant' FOR UPDATE");
      const seq = Number(cnt?.value ?? 0) + 1;
      await run(c, "UPDATE counters SET value = ? WHERE name = 'participant'", [seq]);
      const code = participantCode(seq);
      const now = new Date();
      const pr = await run(c,
        'INSERT INTO participants (user_id, seq, code, status, screen_score, ai_verdict, ai_confidence, ai_reason, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [user.id, seq, code, suspicious ? 'suspicious' : 'active', score, ...aiCols, now, now]);
      await run(c,
        `INSERT INTO photos (participant_id, status, tmp_path, width, height, bytes, sha256, screen_score, next_try_at, created_at)
         VALUES (?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [pr.insertId, file, width, height, jpeg.length, digest, score, now, now]);
      return { code, createdAt: now.toISOString() } as const;
    });
    if ('already' in out) { await unlink(file).catch(() => undefined); return { ok: false, error: 'already', code: out.already }; }
    ctx.kick();
    const need = !(await subsOk(ctx, s, user));
    return { ok: true, code: out.code, createdAt: out.createdAt, suspicious, subscribe: need ? subsLinks(s) : null, subText: s.subText };
  } catch (e) {
    await unlink(file).catch(() => undefined);
    if ((e as { code?: string }).code === 'ER_DUP_ENTRY') return { ok: false, error: 'duplicate' };
    throw e;
  }
}

export type SubscribedResult =
  | { ok: true; code: string | null; createdAt: string | null }
  | { ok: false; error: 'not_member'; channel: string };

/** K17: Mini App'dagi «Obuna bo'ldim» — Telegram obunasi tekshiriladi, chipta botga yuboriladi. */
export async function confirmSubs(ctx: Ctx, user: UserRow): Promise<SubscribedResult> {
  const s = await ctx.settings.get();
  if (subsConfigured(s) && (await tgMember(ctx, s, user.tg_id, true)) === false) return { ok: false, error: 'not_member', channel: s.subTelegram ?? '' };
  await markSubs(ctx, user.id);
  const p = await participantOf(ctx.db, user.id);
  if (!p || p.status === 'cancelled') return { ok: true, code: null, createdAt: null };
  await sendTicket(ctx, p.id).catch((e: unknown) => { ctx.log.warn({ err: String(e) }, 'chipta yuborilmadi'); });
  return { ok: true, code: p.code, createdAt: new Date(p.created_at).toISOString() };
}
