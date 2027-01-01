/**
 * K17: konkurs chiptasi — shaxsiy raqam yozilgan chiroyli rasm (1080×1440, JPEG).
 * Faqat sof JS (jimp): fon gradienti, oltin konfetti, oq chipta kartasi, mijoz rasmi, teshikli chiziq, raqam.
 * Shriftlar bitmap (ASCII) — kirill ism lotinga o'giriladi.
 */
import { Jimp, loadFont, measureText, measureTextHeight } from 'jimp';
import { join } from 'node:path';

/** Faqat piksel bilan ishlaydigan yordamchilar uchun (jimp turlari bir-biriga mos kelmaydi). */
type Img = { bitmap: { width: number; height: number; data: Buffer } };
type JImg = Awaited<ReturnType<typeof Jimp.read>>;
/** `new Jimp` va `Jimp.read` turlari jimp ichida mos emas — bitta turga keltiriladi. */
const canvas = (width: number, height: number, color: number): JImg => new Jimp({ width, height, color }) as unknown as JImg;
type Font = Awaited<ReturnType<typeof loadFont>>;
type RGB = [number, number, number];

const W = 1080;
const H = 1440;
const TOP: RGB = [6, 46, 31];
const BOTTOM: RGB = [14, 110, 66];
const GOLD: RGB = [246, 197, 66];
const GREEN: RGB = [18, 161, 80];
const GREEN_D: RGB = [10, 122, 60];
const INK: RGB = [17, 24, 39];
const MUTED: RGB = [107, 114, 128];

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const bgAt = (y: number): RGB => mix(TOP, BOTTOM, y / H);

/** Kod bo'yicha takrorlanadigan tasodifiy sonlar (har chiptada bir xil bezak). */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: "'", ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h',
};
/** Bitmap shrift uchun: kirill → lotin, boshqa belgilar olib tashlanadi. */
export function asciiName(s: string): string {
  const out = [...s].map((c) => {
    const l = c.toLowerCase();
    const t = CYR[l];
    if (t === undefined) return c;
    return c === l ? t : t.charAt(0).toUpperCase() + t.slice(1);
  }).join('');
  return out.replace(/[‘’ʻʼ`]/g, "'").replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** Yumaloq to'rtburchakni bo'yash (yumshoq qirra, alfa aralashtirish). */
function fillRound(img: Img, x0: number, y0: number, w: number, h: number, r: number, color: (x: number, y: number) => RGB, alpha = 1): void {
  const d = img.bitmap.data;
  const iw = img.bitmap.width;
  for (let y = Math.max(0, y0); y < Math.min(img.bitmap.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(iw, x0 + w); x++) {
      const cx = Math.max(x0 + r - x - 0.5, 0, x - (x0 + w - r) + 0.5);
      const cy = Math.max(y0 + r - y - 0.5, 0, y - (y0 + h - r) + 0.5);
      const edge = r - Math.hypot(cx, cy);
      if (edge <= -1) continue;
      const a = alpha * Math.min(1, edge + 1);
      const c = color(x, y);
      const p = (y * iw + x) * 4;
      d[p] = d[p]! * (1 - a) + c[0] * a;
      d[p + 1] = d[p + 1]! * (1 - a) + c[1] * a;
      d[p + 2] = d[p + 2]! * (1 - a) + c[2] * a;
    }
  }
}

function fillCircle(img: Img, cx: number, cy: number, r: number, color: (x: number, y: number) => RGB, alpha = 1): void {
  fillRound(img, Math.round(cx - r), Math.round(cy - r), Math.round(r * 2), Math.round(r * 2), r, color, alpha);
}

/** Rasmning burchaklarini yumaloqlash (alfa). */
function roundMask(img: Img, r: number): void {
  const { width: w, height: h, data: d } = img.bitmap;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cx = Math.max(r - x - 0.5, 0, x - (w - r) + 0.5);
      const cy = Math.max(r - y - 0.5, 0, y - (h - r) + 0.5);
      const edge = r - Math.hypot(cx, cy);
      if (edge < 1) d[(y * w + x) * 4 + 3] = Math.max(0, Math.round(255 * Math.max(0, edge)));
    }
  }
}

export class TicketMaker {
  private res: Promise<{ big: Font; mid: Font; midD: Font; nameF: Font; logo: JImg }> | null = null;
  constructor(private assetsDir: string) {}

  private load() {
    const f = (n: string) => loadFont(join(this.assetsDir, `fonts/${n}/${n}.fnt`));
    this.res ??= (async () => ({
      big: await f('open-sans-128-white'),
      mid: await f('open-sans-32-white'),
      midD: await f('open-sans-32-black'),
      nameF: await f('open-sans-64-black'),
      logo: await Jimp.read(join(this.assetsDir, 'logo-white.png')),
    }))();
    return this.res;
  }

  /** Matn qatlami: rangga bo'yaladi, kerak bo'lsa kenglikka sig'diriladi, markazga qo'yiladi. */
  private text(img: JImg, font: Font, text: string, cx: number, y: number, color: RGB, maxW = W - 160, spacing = 0): number {
    const chars = spacing ? [...text] : [text];
    const widths = chars.map((c) => measureText(font, c));
    const tw = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
    const th = measureTextHeight(font, text, tw + 10);
    const layer = canvas(Math.max(1, tw + 8), Math.max(1, th), 0x00000000);
    let x = 4;
    chars.forEach((c, i) => { layer.print({ font, x, y: 0, text: c }); x += widths[i]! + spacing; });
    const d = layer.bitmap.data;
    for (let p = 0; p < d.length; p += 4) { d[p] = color[0]; d[p + 1] = color[1]; d[p + 2] = color[2]; }
    if (layer.bitmap.width > maxW) layer.resize({ w: maxW });
    img.composite(layer, Math.round(cx - layer.bitmap.width / 2), y);
    return layer.bitmap.height;
  }

  async make(o: { code: string; name: string; when: string; title: string; photo: Buffer | null }): Promise<Buffer> {
    const f = await this.load();
    const img = canvas(W, H, 0xffffffff);
    const rand = rng(o.code);

    // fon: gradient + yuqorida yorug' nur
    const d = img.bitmap.data;
    for (let y = 0; y < H; y++) {
      const base = bgAt(y);
      for (let x = 0; x < W; x++) {
        const g = Math.max(0, 1 - Math.hypot((x - W / 2) / 620, (y - 120) / 420));
        const p = (y * W + x) * 4;
        d[p] = base[0] + 60 * g * g;
        d[p + 1] = base[1] + 110 * g * g;
        d[p + 2] = base[2] + 60 * g * g;
      }
    }
    // konfetti (oltin va oq) — chetlarda
    for (let i = 0; i < 70; i++) {
      const x = rand() * W;
      const y = rand() * H;
      if (x > 90 && x < W - 90 && y > 250 && y < H - 90) continue;
      if (x > 220 && x < W - 220 && (y < 270 || y > H - 110)) continue; // yozuvlar ustiga tushmasin
      const gold = rand() > 0.35;
      const r = 3 + rand() * 9;
      if (rand() > 0.5) fillCircle(img, x, y, r, () => (gold ? GOLD : [255, 255, 255]), 0.35 + rand() * 0.5);
      else fillRound(img, Math.round(x), Math.round(y), Math.round(r * 2.6), Math.round(r), 2, () => (gold ? GOLD : [255, 255, 255]), 0.35 + rand() * 0.5);
    }

    // sarlavha
    const logo = f.logo.clone().resize({ h: 104 });
    img.composite(logo, Math.round((W - logo.bitmap.width) / 2), 48);
    this.text(img, f.mid, 'KONKURS CHIPTASI', W / 2, 172, GOLD, W - 160, 6);
    const title = asciiName(o.title).toUpperCase();
    if (title) this.text(img, f.mid, title, W / 2, 214, [220, 252, 231], W - 200);

    // chipta kartasi (soya + oq)
    const cx = 70, cy = 270, cw = W - 140, ch = 1080, cr = 46;
    fillRound(img, cx + 6, cy + 18, cw, ch, cr, () => [0, 0, 0], 0.28);
    fillRound(img, cx, cy, cw, ch, cr, () => [255, 255, 255]);

    // mijoz rasmi
    const px = cx + 40, py = cy + 40, pw = cw - 80, ph = 540;
    if (o.photo) {
      try {
        const photo = await Jimp.read(o.photo);
        photo.cover({ w: pw, h: ph });
        roundMask(photo, 30);
        img.composite(photo, px, py);
      } catch { fillRound(img, px, py, pw, ph, 30, () => [236, 253, 243]); }
    } else {
      fillRound(img, px, py, pw, ph, 30, (_x, y) => mix([236, 253, 243], [209, 250, 229], (y - py) / ph));
      const l = f.logo.clone().resize({ h: 120 });
      l.scan(0, 0, l.bitmap.width, l.bitmap.height, (_x, _y, i) => { l.bitmap.data[i] = GREEN[0]; l.bitmap.data[i + 1] = GREEN[1]; l.bitmap.data[i + 2] = GREEN[2]; });
      img.composite(l, Math.round(W / 2 - l.bitmap.width / 2), py + ph / 2 - 60);
    }
    // "jonli kamera" belgisi rasm ustida
    fillRound(img, px + 24, py + 24, 272, 52, 26, () => [0, 0, 0], 0.55);
    fillCircle(img, px + 52, py + 50, 9, () => [34, 197, 94]);
    this.text(img, f.mid, 'JONLI KAMERA', px + 176, py + 31, [255, 255, 255], 200);

    // teshikli chiziq
    const perf = py + ph + 46;
    fillCircle(img, cx, perf, 36, (_x, y) => bgAt(y));
    fillCircle(img, cx + cw, perf, 36, (_x, y) => bgAt(y));
    for (let x = cx + 60; x < cx + cw - 60; x += 30) fillRound(img, x, perf - 2, 16, 4, 2, () => [209, 213, 219]);

    // raqam
    this.text(img, f.midD, 'ISHTIROKCHI RAQAMI', W / 2, perf + 34, MUTED, W - 200, 4);
    const bx = cx + 60, by = perf + 86, bw = cw - 120, bh = 176;
    fillRound(img, bx, by + 10, bw, bh, bh / 2, () => GREEN_D, 0.35);
    fillRound(img, bx, by, bw, bh, bh / 2, (x) => mix(GREEN, GREEN_D, (x - bx) / bw));
    const codeH = measureTextHeight(f.big, o.code, 2000);
    const shown = Math.min(1, (bw - 90) / (measureText(f.big, o.code) + 8));
    this.text(img, f.big, o.code, W / 2, Math.round(by + (bh - codeH * shown) / 2), [255, 255, 255], bw - 90);

    // ism va vaqt
    const name = asciiName(o.name);
    if (name) this.text(img, f.nameF, name, W / 2, by + bh + 30, INK, cw - 120);
    this.text(img, f.midD, o.when, W / 2, by + bh + 112, MUTED, cw - 120);

    // pastki yozuv
    this.text(img, f.mid, 'Omad tilaymiz!', W / 2, cy + ch + 34, GOLD);
    return img.getBuffer('image/jpeg', { quality: 90 });
  }
}
