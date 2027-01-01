import { initData } from './tg';

export type AppState =
  | { status: 'not_registered' | 'closed' | 'paused' | 'banned' | 'subscribe'; title: string; message?: string }
  | { status: 'ready'; title: string; name: string }
  | { status: 'participant'; title: string; name: string; code: string; createdAt: string; cancelled: boolean };

export class ApiError extends Error {
  constructor(public status: number, public code: string, public extra: Record<string, unknown> = {}) { super(code); }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/app/${path}`, { ...init, headers: { 'x-init-data': initData(), ...(init.headers ?? {}) } });
  } catch { throw new ApiError(0, 'network'); }
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, typeof j.error === 'string' ? j.error : 'server', j);
  return j as T;
}

export const getMe = () => req<AppState>('me');
export const getCaptureToken = () => req<{ token: string }>('capture-token', { method: 'POST' });
/** K14: yuborishdan oldin tekshirish (ro'yxatga olmaydi). */
export const checkPhoto = (blob: Blob, token: string) =>
  req<{ ok: true }>('check', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg', 'x-capture-token': token } });
export const sendPhoto = (blob: Blob, token: string) =>
  req<{ code: string; createdAt: string }>('photo', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg', 'x-capture-token': token } });

/** Server xatolari — foydalanuvchiga tushunarli matn. */
export const ERRORS: Record<string, string> = {
  network: "Internet aloqasi yo'q. Tekshirib, qayta urinib ko'ring.",
  auth: "Ilovani bot ichidagi «Rasmga olish» tugmasi orqali oching.",
  screen: "Rasm ekrandan yoki boshqa rasm ustidan olinganga o'xshaydi. Mahsulotning o'zini jonli rasmga oling.",
  duplicate: 'Bu rasm avval yuborilgan. Yangi jonli rasm oling.',
  not_barff: "Rasmda BARFF mahsuloti topilmadi. Faqat BARFF mahsulotini rasmga oling.",
  too_small: "Rasm juda kichik. Kamerani mahsulotga yaqinroq tuting.",
  too_big: 'Rasm hajmi juda katta.',
  bad_type: "Rasm formati noto'g'ri.",
  bad_image: "Rasmni o'qib bo'lmadi. Qayta oling.",
  token: "Kamera seansi tugadi. Qayta rasmga oling.",
  too_many: "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring.",
  closed: 'Konkurs hozir faol emas.',
  paused: "Konkurs vaqtincha to'xtatilgan.",
  not_registered: "Avval botda ro'yxatdan o'ting.",
  banned: 'Kechirasiz, siz konkursda qatnasha olmaysiz.',
  subscribe: "Avval botdagi sahifalarga obuna bo'ling va «Obuna bo'ldim» tugmasini bosing.",
  server: "Xatolik yuz berdi. Qayta urinib ko'ring.",
};
export const errText = (e: unknown): string => {
  // server matni (SMY'da o'zgartiriladi) — faqat BARFF tekshiruvi uchun
  if (e instanceof ApiError && e.code === 'not_barff' && typeof e.extra.message === 'string' && e.extra.message) return e.extra.message;
  return ERRORS[e instanceof ApiError ? e.code : 'server'] ?? ERRORS.server!;
};
