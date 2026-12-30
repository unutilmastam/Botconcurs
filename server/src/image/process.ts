import { Jimp, loadFont, measureText } from 'jimp';
import { join } from 'node:path';
import { sha256 } from '../lib/crypto.js';
import { screenScore, toGray } from './screen.js';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_SIDE = 1600;
export const MIN_SIDE = 480;

type Img = Awaited<ReturnType<typeof Jimp.read>>;
type Font = Awaited<ReturnType<typeof loadFont>>;

export class ImageError extends Error {
  constructor(public code: 'bad_type' | 'too_big' | 'too_small' | 'bad_image') { super(code); }
}

export function isJpeg(b: Buffer): boolean {
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

/** Rasmni o'qish, o'lcham tekshiruvi, MAX_SIDE gacha kichraytirish, ekran ballini hisoblash. */
export async function analyze(input: Buffer): Promise<{ img: Img; score: number }> {
  if (input.length > MAX_UPLOAD_BYTES) throw new ImageError('too_big');
  if (!isJpeg(input)) throw new ImageError('bad_type');
  let img: Img;
  try { img = await Jimp.read(input); } catch { throw new ImageError('bad_image'); }
  const { width: w, height: h } = img.bitmap;
  if (Math.min(w, h) < MIN_SIDE * 0.75 || Math.max(w, h) < MIN_SIDE) throw new ImageError('too_small');
  if (Math.max(w, h) > MAX_SIDE) {
    if (w >= h) img.resize({ w: MAX_SIDE }); else img.resize({ h: MAX_SIDE });
  }
  const score = screenScore(toGray(img.bitmap.data, img.bitmap.width, img.bitmap.height));
  return { img, score };
}

export class Watermarker {
  private fonts: Promise<{ big: Font; mid: Font; small: Font; logo: Img }> | null = null;
  constructor(private assetsDir: string) {}

  private load() {
    this.fonts ??= (async () => ({
      big: await loadFont(join(this.assetsDir, 'fonts/open-sans-64-white/open-sans-64-white.fnt')),
      mid: await loadFont(join(this.assetsDir, 'fonts/open-sans-32-white/open-sans-32-white.fnt')),
      small: await loadFont(join(this.assetsDir, 'fonts/open-sans-16-white/open-sans-16-white.fnt')),
      logo: await Jimp.read(join(this.assetsDir, 'logo-white.png')),
    }))();
    return this.fonts;
  }

  /**
   * Pastki qismiga belgi: to'q yashil soya, BARFF logosi, ishtirokchi raqami, server vaqti.
   * Matn faqat lotin (shrift ASCII) — "·" o'rniga "|".
   */
  async apply(img: Img, code: string, when: string): Promise<{ jpeg: Buffer; width: number; height: number }> {
    const f = await this.load();
    const { width: w, height: h } = img.bitmap;
    const big = w >= 1000;
    const strip = Math.round(Math.max(110, Math.min(220, h * 0.15)));
    const d = img.bitmap.data;
    // gradient: yuqorida shaffof → pastda to'q yashil (#062A1C, 0.9)
    for (let y = h - strip; y < h; y++) {
      const t = (y - (h - strip)) / strip;
      const a = Math.min(0.9, t * 1.35);
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        d[p] = d[p]! * (1 - a) + 6 * a;
        d[p + 1] = d[p + 1]! * (1 - a) + 42 * a;
        d[p + 2] = d[p + 2]! * (1 - a) + 28 * a;
      }
    }
    const pad = Math.round(strip * 0.16);
    const logoH = Math.round(strip * 0.52);
    const logo = f.logo.clone().resize({ h: logoH });
    const ly = h - pad - logoH;
    img.composite(logo, pad, ly);
    const tx = pad * 2 + logo.bitmap.width;
    const l1 = big ? f.big : f.mid;
    const l2 = big ? f.mid : f.small;
    const l1h = big ? 64 : 32, l2h = big ? 32 : 16;
    const top = h - pad - (l1h + l2h + 4);
    img.print({ font: l1, x: tx, y: top - Math.round(l1h * 0.12), text: code });
    img.print({ font: l2, x: tx + 2, y: top + l1h, text: `${when}  |  jonli kamera` });
    // o'ng tomonda kichik yozuv
    const tag = 'BARFF Grand Giveaway';
    img.print({ font: f.small, x: w - pad - measureText(f.small, tag), y: h - pad - 18, text: tag });
    const jpeg = await img.getBuffer('image/jpeg', { quality: 86 });
    return { jpeg, width: w, height: h };
  }
}

export const digest = (b: Buffer): string => sha256(b);
