import { Jimp } from 'jimp';
import { readdirSync } from 'node:fs';
import { screenRatio, toGray } from '../src/image/screen.js';
import { asPhoto, asScreenShot } from './simulate.js';

const P = '/home/user/barff-diler/assets/products';
for (const name of readdirSync(P).filter((n) => n !== 'qulupnay-ananas')) {
  const src = await Jimp.read(`${P}/${name}/${name}-350-front.png`);
  const scores: string[] = [];
  for (const [label, buf] of [
    ['real', await asPhoto(src.clone().resize({ w: 1400 }))],
    ['real-small', await asPhoto(src.clone().resize({ w: 900 }), 10, 75)],
    ['scr4', await asScreenShot(src, 4, 2.5)],
    ['scr3', await asScreenShot(src, 3, 7, 1200)],
    ['scr6', await asScreenShot(src, 6, 0.5, 1600)],
  ] as const) {
    const j = await Jimp.read(buf);
    scores.push(`${label}=${(screenRatio(toGray(j.bitmap.data, j.bitmap.width, j.bitmap.height))).toFixed(1)}`);
  }
  console.log(name.padEnd(18), scores.join('  '));
}
