/** Zavod paneli API (cookie sessiya, `/panel/api`). */
export type Perms = { moderate: boolean; export: boolean; draw: boolean; broadcast: boolean };
export type Me = { name: string; login: string; perms: Perms; title: string };
export type Status = {
  contest: 'open' | 'before' | 'after' | 'paused'; title: string;
  counts: Record<'registered' | 'active' | 'suspicious' | 'cancelled' | 'last24h' | 'rejected24h' | 'users', number>;
  days: { date: string; count: number }[];
};
export type PStatus = 'active' | 'suspicious' | 'cancelled';
export type Participant = {
  id: number; code: string; status: PStatus; screenScore: number | null; note: string | null; createdAt: string;
  username: string | null; name: string; phone: string; photoId: number | null; photoStatus: string | null;
};
export type Draw = { id: number; title: string; poolSize: number; createdAt: string; actor: string | null; winners: { place: number; code: string; name: string; phone: string }[] };
export type Broadcast = { id: number; text: string; status: string; total: number; sent: number; failed: number; createdAt: string };

export class ApiError extends Error {
  constructor(public status: number, public code: string, public extra: Record<string, unknown> = {}) { super(code); }
}
let onAuthLost: () => void = () => undefined;
export const setOnAuthLost = (f: () => void) => { onAuthLost = f; };

async function req<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`/panel/api${path}`, {
      credentials: 'same-origin', ...rest,
      headers: { 'x-panel': '1', ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(rest.headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch { throw new ApiError(0, 'network'); }
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = typeof j.error === 'string' ? j.error : 'server';
    if (res.status === 401 && code === 'auth') onAuthLost();
    throw new ApiError(res.status, code, j);
  }
  return j as T;
}

export const api = {
  login: (login: string, password: string) => req<{ ok: true }>('/login', { method: 'POST', json: { login, password } }),
  logout: () => req<{ ok: true }>('/logout', { method: 'POST', json: {} }),
  me: () => req<Me>('/me'),
  status: () => req<Status>('/status'),
  participants: (q: string, status: string, page: number) =>
    req<{ total: number; page: number; size: number; items: Participant[] }>(`/participants?${new URLSearchParams({ q, status, page: String(page), size: '30' })}`),
  setStatus: (id: number, status: PStatus, note: string, notify: boolean) => req<{ ok: true }>(`/participants/${id}/status`, { method: 'POST', json: { status, note, notify } }),
  draws: () => req<{ items: Draw[] }>('/draws'),
  runDraw: (title: string, count: number, includeSuspicious: boolean) => req<{ winners: Draw['winners']; poolSize: number }>('/draws', { method: 'POST', json: { title, count, includeSuspicious, excludePrevious: true } }),
  broadcasts: () => req<{ items: Broadcast[] }>('/broadcasts'),
  sendBroadcast: (audience: string, text: string) => req<{ total: number }>('/broadcasts', { method: 'POST', json: { audience, text } }),
};
export const photoSrc = (id: number) => `/panel/api/photos/${id}`;
export const exportHref = '/panel/api/export.csv';

const ERR: Record<string, string> = {
  network: "Internet aloqasi yo'q. Qayta urinib ko'ring.",
  bad_credentials: "Login yoki parol noto'g'ri.",
  disabled: "Hisobingiz vaqtincha o'chirilgan. Administrator bilan bog'laning.",
  too_many: "Juda ko'p urinish. 15 daqiqadan keyin qayta urinib ko'ring.",
  forbidden: "Bu amal uchun ruxsat berilmagan.",
  pool: "G'olib aniqlash uchun ishtirokchilar yetarli emas.",
  running: "Boshqa e'lon hali yuborilmoqda.",
  invalid: "Ma'lumot noto'g'ri to'ldirilgan.",
  server: "Xatolik yuz berdi. Qayta urinib ko'ring.",
};
export function errText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'locked') return `Ko'p marta xato kiritildi. ${String(e.extra.minutes ?? 15)} daqiqadan keyin urinib ko'ring.`;
  return ERR[e instanceof ApiError ? e.code : 'server'] ?? ERR.server!;
}
