import { fft2mag } from './fft.js';

/**
 * "Ekrandan olingan rasm"ni taxminiy aniqlash (sun'iy intellektsiz).
 * Telefon yoki monitor ekranini suratga olganda piksellar to'ri va kamera sensori ustma-ust tushib,
 * rasmda takrorlanuvchi naqsh (moire) paydo bo'ladi. U chastota spektrida alohida, keskin
 * "cho'qqi"lar bo'lib ko'rinadi; oddiy (tabiiy) rasmda bunday ajralgan cho'qqilar deyarli bo'lmaydi.
 * Natija 0–100 ball: qancha katta bo'lsa, ekran ehtimoli shuncha yuqori. 100% aniq usul emas —
 * chegaralar admin paneldan sozlanadi.
 */
export type Gray = { w: number; h: number; data: Float64Array };

const N = 256;

export function toGray(rgba: Uint8Array | Buffer, w: number, h: number): Gray {
  const data = new Float64Array(w * h);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) data[i] = 0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!;
  return { w, h, data };
}

/** Bitta 256x256 bo'lakning amplituda spektri (oyna bilan). null — deyarli bir xil rangli joy. */
function cropSpectrum(g: Gray, x0: number, y0: number, win: Float64Array): Float64Array | null {
  const buf = new Float64Array(N * N);
  let mean = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) mean += g.data[(y0 + y) * g.w + x0 + x]!;
  mean /= N * N;
  let varSum = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = g.data[(y0 + y) * g.w + x0 + x]! - mean;
    varSum += v * v;
    buf[y * N + x] = v * win[x]! * win[y]!;
  }
  if (varSum / (N * N) < 4) return null;
  return fft2mag(buf, N);
}

/** O'rtacha spektrdagi eng ajralgan cho'qqi: amplituda / atrofdagi o'rtacha. */
export function peakRatio(S: Float64Array): number {
  const at = (fx: number, fy: number): number => S[((fy + N) % N) * N + ((fx + N) % N)]!;
  const H = N / 2;
  let best = 1;
  for (let fy = -H + 5; fy < H - 5; fy++) {
    for (let fx = 0; fx < H - 5; fx++) {
      const r = Math.hypot(fx, fy);
      if (r < 12 || r > H - 6) continue;
      const c = at(fx, fy);
      let s = 0, cnt = 0, local = true;
      for (let dy = -4; dy <= 4 && local; dy++) for (let dx = -4; dx <= 4; dx++) {
        const v = at(fx + dx, fy + dy);
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) { if ((dx || dy) && v > c) { local = false; break; } continue; }
        s += v; cnt++;
      }
      if (!local) continue;
      const ratio = c / (s / cnt + 1e-9);
      if (ratio > best) best = ratio;
    }
  }
  return best;
}

/** Xom o'lchov (sinov va sozlash uchun): bir necha bo'lak spektrining o'rtachasidagi cho'qqi nisbati. */
export function screenRatio(g: Gray): number {
  if (g.w < N || g.h < N) return 1;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const acc = new Float64Array(N * N);
  let used = 0;
  for (const py of [0.25, 0.5, 0.75]) for (const px of [0.25, 0.5, 0.75]) {
    const x0 = Math.max(0, Math.min(g.w - N, Math.round(g.w * px - N / 2)));
    const y0 = Math.max(0, Math.min(g.h - N, Math.round(g.h * py - N / 2)));
    const S = cropSpectrum(g, x0, y0, win);
    if (!S) continue;
    for (let i = 0; i < acc.length; i++) acc[i] = acc[i]! + S[i]!;
    used++;
  }
  return used ? peakRatio(acc) : 1;
}

/** 0–100 ball (log shkala): nisbat LO va undan past — 0, HI va undan yuqori — 100. */
export const SCREEN_LO = 4;
export const SCREEN_HI = 14;
export function screenScore(g: Gray): number {
  const r = screenRatio(g);
  const v = (Math.log(r) - Math.log(SCREEN_LO)) / (Math.log(SCREEN_HI) - Math.log(SCREEN_LO));
  return Math.round(Math.max(0, Math.min(1, v)) * 1000) / 10;
}
