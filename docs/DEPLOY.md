# Serverga o'rnatish (cPanel, bir marta)

Kompyuter shart emas — hammasi cPanel (brauzer) va SMY Control orqali.

## 1. Baza
cPanel → **MySQL Databases**: yangi baza va foydalanuvchi yarating, foydalanuvchiga bazaga **ALL PRIVILEGES** bering.
Jadvallar server birinchi ishga tushganda o'zi yaratiladi.

## 2. Subdomen
cPanel → **Domains**: masalan `konkurs.barff.uz` yarating. SSL (AutoSSL) yoqilgan bo'lsin — Telegram faqat HTTPS bilan ishlaydi.

## 3. Kodni olish (Git)
cPanel → **Git Version Control** → Create:
- Clone URL: `https://github.com/unutilmastam/Botconcurs.git`
- Branch: **deploy** (main emas!)
- Repository Path: `konkurs-deploy`

## 4. Node.js ilova
cPanel → **Setup Node.js App** → Create:
- Node.js versiyasi: 20 yoki 22
- Application root: `barff-konkurs`
- Application URL: `konkurs.barff.uz`
- Startup file: `app.cjs`

Yaratilgach, **File Manager** → `barff-konkurs/.env` fayl yarating (namuna: `.env.example`):
`DATABASE_URL`, `APP_SECRET` (32+ tasodifiy belgi), `PUBLIC_URL`, `SMY_KEY`.
`SMY_KEY` ni SMY Control → Konkurs → Sozlamalar → Ulanish → **Yangi kalit** tugmasidan oling.
Kalitni hech kimga (chatga ham) yubormang.

## 5. Avtomatik yangilanish
cPanel → **Cron Jobs** → har 5 daqiqa (`*/5 * * * *`):
```
bash $HOME/konkurs-deploy/server-pull.sh
```
Ixtiyoriy: `~/.konkurs-deploy/config` faylga `DEPLOY_URL=https://konkurs.barff.uz` yozilsa, yangilanishdan keyin
ishlashi tekshiriladi, xato bo'lsa eski versiya o'zi tiklanadi. Log: `~/konkurs-deploy.log`.

Tekshiruv: `https://konkurs.barff.uz/health` → `{"ok":true,...}`.

## 6. SMY Control'da ulash
SMY → bosh sahifa → **Konkurs** → Sozlamalar → Ulanish: manzil `https://konkurs.barff.uz` + o'sha kalit → Saqlash.

## 7. Bot
1. @BotFather → yangi bot → tokenni **SMY → Konkurs → Sozlamalar → Telegram bot** ga kiriting (shifrlab saqlanadi, webhook o'zi o'rnatiladi).
2. Yopiq Telegram kanal yarating (rasmlar saqlanadi), botni kanalga **admin** qiling.
   Kanal ID (`-100...`) ni Sozlamalar → Saqlash kanali ga yozib **Sinash** ni bosing.
3. Sanalar, matnlar, banner — shu yerda.

## 8. Zavod egasi paneli
SMY → Konkurs → **Zavod hisobi** → Hisob qo'shish: login va parolni belgilang, ruxsatlarni tanlang.
Ekranda chiqqan manzil (`https://konkurs.barff.uz/panel/`), login va parolni egasiga bering.
