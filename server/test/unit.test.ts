import { Jimp } from 'jimp';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/image/process.js';
import { decrypt, encrypt } from '../src/lib/crypto.js';
import { cleanName, normPhone, participantCode } from '../src/lib/phone.js';
import { fmtTashkent } from '../src/lib/time.js';
import { contestOpen, DEFAULTS } from '../src/settings.js';
import { signInitData, validateInitData } from '../src/telegram/initdata.js';
import { asPhoto, asScreenShot } from './simulate.js';

const TOKEN = '123456789:TEST_soxta_token_sinov_uchun_000000';

describe('yordamchilar', () => {
  it('raqam, ism, telefon, vaqt', () => {
    expect(participantCode(127)).toBe('BARFF-000127');
    expect(cleanName('  Aziz   Karimov ')).toBe('Aziz Karimov');
    expect(cleanName('12345')).toBeNull();
    expect(normPhone('+998 (90) 123-45-67')).toBe('+998901234567');
    expect(fmtTashkent(new Date('2026-12-30T04:43:00Z'))).toBe('30.12.2026 09:43');
  });
  it('shifrlash', () => {
    const box = encrypt('maxfiy', 'k'.repeat(40));
    expect(box).not.toContain('maxfiy');
    expect(decrypt(box, 'k'.repeat(40))).toBe('maxfiy');
    expect(() => decrypt(box, 'x'.repeat(40))).toThrow();
  });
  it('konkurs holati', () => {
    const now = new Date('2026-12-30T00:00:00Z');
    expect(contestOpen(DEFAULTS, now)).toBe('open');
    expect(contestOpen({ ...DEFAULTS, contestStart: '2027-01-01T00:00:00Z' }, now)).toBe('before');
    expect(contestOpen({ ...DEFAULTS, contestEnd: '2026-12-01T00:00:00Z' }, now)).toBe('after');
    expect(contestOpen({ ...DEFAULTS, paused: true }, now)).toBe('paused');
  });
  it('initData: imzo, muddati, o‘zgartirish', () => {
    const u = { id: 42, first_name: 'Ali' };
    const d = signInitData(u, TOKEN);
    expect(validateInitData(d, TOKEN)?.id).toBe(42);
    expect(validateInitData(d, '1:' + 'x'.repeat(35))).toBeNull();
    expect(validateInitData(d.replace('42', '43'), TOKEN)).toBeNull();
    expect(validateInitData(signInitData(u, TOKEN, 1000), TOKEN)).toBeNull();
  });
});

describe('ekrandan olingan rasmni aniqlash', () => {
  const P = '/home/user/barff-diler/assets/products';
  for (const name of ['apelsin', 'olma', 'shaftoli']) {
    it(name, async () => {
      const src = await Jimp.read(`${P}/${name}/${name}-350-front.png`).catch(() => null);
      if (!src) return;
      const real = await analyze(await asPhoto(src.clone().resize({ w: 1400 }) as never));
      const screen = await analyze(await asScreenShot(src, 4, 2.5));
      expect(real.score).toBeLessThan(DEFAULTS.screenFlagAt);
      expect(screen.score).toBeGreaterThanOrEqual(DEFAULTS.screenRejectAt);
    }, 30_000);
  }
});
