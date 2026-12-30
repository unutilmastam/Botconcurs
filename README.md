# BARFF Grand Giveaway — konkurs boti

Telegram bot + Mini App (jonli kamera) + server. Boshqaruv **SMY Control** ilovasidagi **Konkurs** oynasida.

## Ishtirok jarayoni

1. Foydalanuvchi botda **Konkursda qatnashish** ni bosadi → ism → telefon (faqat "Raqamni yuborish" tugmasi).
2. **Rasmga olish** — Mini App ochiladi, faqat jonli kamera (galereya yo'q).
3. Rasm serverda tekshiriladi: o'lcham, takror rasm, **boshqa ekrandan olingan rasm** (moiré/piksel to'ri tahlili).
4. Qabul qilinsa — ishtirokchi raqami beriladi (`BARFF-000127`). Rasmga BARFF belgisi, raqam va vaqt yoziladi,
   navbat orqali Telegram saqlash kanaliga yuboriladi, foydalanuvchiga ham qaytariladi.
5. Har bir odam bir marta qatnashadi (Telegram akkaunt va telefon raqami bo'yicha).

## SMY Control'dan boshqariladi

Umumiy ko'rsatkichlar, to'xtatish/davom ettirish · ishtirokchilar (qidiruv, rasm, tasdiqlash/shubhali/bekor, Excel) ·
g'oliblarni tasodifiy aniqlash · botda e'lon yuborish · bot tokeni, saqlash kanali, sanalar, matnlar · jurnal.

## Tuzilma

| Papka | Nima |
|---|---|
| `server/` | Fastify + MySQL. Bot webhook, Mini App API, rasm belgisi, ekran tekshiruvi, navbat, SMY API (`/smy/v1`) |
| `web/` | Mini App (React, kamera) — `/app/` manzilida server o'zi beradi |
| `scripts/server-pull.sh` | cPanel'da avtomatik yangilanish |
| `docs/DEPLOY.md` | Serverga o'rnatish yo'riqnomasi |

## Tekshiruv

`npm ci && npm run typecheck && npm test && npm run build` (test uchun MySQL: `TEST_DATABASE_URL`).
GitHub Actions: `CI` → yashil bo'lsa `Release` → `deploy` branchi → server 5 daqiqada o'zi oladi.

Rasmlar, matnlar va sanalar keyin SMY'dan o'zgartiriladi. Mahsulot rasmlari namunaviy (MOCK).
