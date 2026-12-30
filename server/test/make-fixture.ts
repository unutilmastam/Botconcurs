import { Jimp } from 'jimp';
import { writeFileSync } from 'node:fs';
import { asPhoto } from './simulate.js';
// sinov rasmi: BARFF maketi (MOCK) + kamera shovqini
const src = await Jimp.read('/home/user/barff-diler/assets/products/granat/granat-350-front.png');
src.resize({ w: 1000 });
writeFileSync(new URL('./fixtures/live.jpg', import.meta.url), await asPhoto(src as never, 6, 84));
