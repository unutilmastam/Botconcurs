/** Telegram Mini App (WebApp) — faqat kerakli qismi. */
type WebApp = {
  initData: string;
  initDataUnsafe?: { user?: { first_name?: string } };
  platform?: string;
  ready(): void;
  expand(): void;
  close(): void;
  openLink?(url: string): void;
  openTelegramLink?(url: string): void;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  disableVerticalSwipes?(): void;
  HapticFeedback?: { impactOccurred(s: 'light' | 'medium' | 'heavy'): void; notificationOccurred(s: 'success' | 'error' | 'warning'): void };
};
declare global { interface Window { Telegram?: { WebApp?: WebApp } } }

export const tg = (): WebApp | null => window.Telegram?.WebApp ?? null;
export const initData = (): string => tg()?.initData ?? '';

export function setupTg(): void {
  const w = tg();
  if (!w) return;
  w.ready();
  w.expand();
  w.setHeaderColor?.('#000000');
  w.setBackgroundColor?.('#000000');
  w.disableVerticalSwipes?.();
}
export const haptic = (k: 'light' | 'medium' | 'success' | 'error'): void => {
  const h = tg()?.HapticFeedback;
  if (!h) return;
  if (k === 'success' || k === 'error') h.notificationOccurred(k); else h.impactOccurred(k);
};
export const closeApp = (): void => { const w = tg(); if (w) w.close(); else window.history.back(); };
/** K17: tashqi havola — Telegram ichida (t.me) yoki brauzerda. */
export const openUrl = (url: string): void => {
  const w = tg();
  if (url.startsWith('https://t.me/') && w?.openTelegramLink) w.openTelegramLink(url);
  else if (w?.openLink) w.openLink(url);
  else window.open(url, '_blank', 'noopener');
};
