import { Jimp } from 'jimp';

/** Jimp turlari zanjirda chalkashadi — sinovda faqat bitmap kerak. */
type J = { bitmap: { data: Buffer; width: number; height: number }; getBuffer(m: 'image/jpeg', o: { quality: number }): Promise<Buffer> } & Record<string, unknown>;

/** Sinov uchun: "kamera" shovqini + JPEG. */
export async function asPhoto(img: J, noise = 6, q = 88): Promise<Buffer> {
  const d = img.bitmap.data;
  let s = 12345;
  const rnd = (): number => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() + rnd() + rnd() - 1.5) * noise;
    for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, d[i + c]! + n));
  }
  return img.getBuffer('image/jpeg', { quality: q });
}

/** Sinov uchun: rasmni LCD ekranda ko'rsatib, uni kamera bilan qayta suratga olishni taqlid qilish. */
export async function asScreenShot(src: Awaited<ReturnType<typeof Jimp.read>>, sub = 4, angle = 2.5, outW = 1400): Promise<Buffer> {
  const base = src.clone().resize({ w: Math.round(outW / 1.1 / sub * 2.2) });
  const w = base.bitmap.width, h = base.bitmap.height;
  const big = new Jimp({ width: w * sub, height: h * sub, color: 0x000000ff });
  const bd = big.bitmap.data, sd = base.bitmap.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4;
    for (let yy = 0; yy < sub - 1; yy++) for (let xx = 0; xx < sub; xx++) {
      const c = Math.min(2, Math.floor((xx * 3) / sub));
      const q = ((y * sub + yy) * w * sub + x * sub + xx) * 4;
      bd[q + c] = sd[p + c]!;
      bd[q + 3] = 255;
    }
  }
  big.rotate(angle);
  big.resize({ w: outW });
  return asPhoto(big as unknown as J, 5, 88);
}
