/** Bot matnlari (o'zbekcha). Admin o'zgartiradiganlari — sozlamalarda (settings.ts). */
/** Tugma yozuvlari (eski klaviaturadan kelgan matn ham tanilsin). */
const LABEL = {
  join: 'Konkursda qatnashish',
  profile: 'Profilim',
  mine: 'Chiptam',
  rules: 'Qoidalar',
  help: 'Yordam',
  sendPhone: 'Raqamni yuborish',
  cancel: 'Bekor qilish',
  camera: 'Rasmga olish',
  prizes: "Sovg'alar",
  subscribed: "Obuna bo'ldim",
  socials: 'Sahifalar',
} as const;
/** Eski klaviatura yozuvlari ham tanilsin. */
const OLD: Partial<Record<keyof typeof LABEL, string[]>> = {
  profile: ['Mening profilim', '👤 Mening profilim'],
  mine: ['Ishtirokim', '🎫 Ishtirokim'],
  socials: ['Sahifalarimiz', '📣 Sahifalarimiz'],
};
/** K15: tugmalar belgili (Telegram tugmasida faqat emoji ko'rinadi) va rangli (`style`). */
const ICON: Record<keyof typeof LABEL, string> = {
  join: '🎁',
  profile: '👤',
  mine: '🎫',
  rules: '📋',
  help: '💬',
  sendPhone: '📱',
  cancel: '✖️',
  camera: '📸',
  prizes: '🏆',
  subscribed: '✅',
  socials: '📣',
};
export type BtnKey = keyof typeof LABEL;
export const BTN = Object.fromEntries(
  (Object.keys(LABEL) as BtnKey[]).map((k) => [k, `${ICON[k]} ${LABEL[k]}`]),
) as Record<BtnKey, string>;
export const isBtn = (text: string, k: BtnKey): boolean => text === BTN[k] || text === LABEL[k] || (OLD[k]?.includes(text) ?? false);

export const T = {
  subsHint: "Hammasiga obuna bo'lgach, pastdagi «✅ Obuna bo'ldim» tugmasini bosing — shaxsiy raqamli chiptangiz darhol keladi.",
  notInChannel: (ch: string) => `Siz hali ${ch} kanaliga obuna bo'lmagansiz. Avval obuna bo'ling, so'ng yana «✅ Obuna bo'ldim» ni bosing.`,
  socials: "📣 <b>BARFF sahifalari</b>\n\nBizni kuzatib boring — yangiliklar va sovg'alar shu yerda:",
  noSocials: "Sahifalarimiz tez orada qo'shiladi.",
  subsThanks: "Rahmat! Obuna shartlari bajarildi ✅",
  ticketSoon: "Rahmat! Chiptangiz tayyorlanmoqda — bir necha soniyada shu yerga keladi 🎫",
  subsForTicket: "🎫 <b>Rasmingiz qabul qilindi!</b>",
  askName: '<b>1 / 2</b>\nIsm va familiyangizni yozing:',
  badName: "Ism va familiyani to'g'ri yozing (masalan: Aziz Karimov).",
  askPhone: "<b>2 / 2</b>\nTelefon raqamingizni yuboring — pastdagi <b>«Raqamni yuborish»</b> tugmasini bosing.",
  phoneOnlyButton: "Raqamni qo'lda yozmang — pastdagi <b>«Raqamni yuborish»</b> tugmasini bosing.",
  notOwnPhone: "Faqat o'zingizning raqamingizni yuboring — pastdagi tugma orqali.",
  phoneTaken: "Bu raqam boshqa Telegram akkauntida ro'yxatdan o'tgan. Har bir raqam bilan faqat bir marta qatnashish mumkin.",
  registered: (name: string) =>
    `<b>Rahmat, ${name}!</b> Oxirgi qadam qoldi.\n\nBARFF mahsulotini qo'lingizga oling va <b>jonli rasmga</b> tushing. Ishtirokchi raqamingiz rasm yuborilgandan so'ng beriladi.`,
  takePhoto: "BARFF mahsulotini jonli rasmga olish uchun pastdagi tugmani bosing.",
  already: (code: string) => `Siz allaqachon konkurs ishtirokchisiz.\nIshtirokchi raqamingiz: <b>${code}</b>`,
  cancelled: 'Bekor qilindi.',
  notJoined: "Siz hali konkursda qatnashmagansiz. «Konkursda qatnashish» tugmasini bosing.",
  profile: (name: string, phone: string, status: string) => `<b>Mening profilim</b>\n\nIsm: ${name}\nTelefon: ${phone}\nHolat: ${status}`,
  mine: (code: string, date: string, status: string) => `<b>Ishtirokim</b>\n\nRaqam: <b>${code}</b>\nSana: ${date}\nHolat: ${status}`,
  prizesHeader: "<b>Konkurs sovg'alari</b>\nQatnashing — bu sovg'alardan biri sizniki bo'lishi mumkin!",
  noPrizes: "Sovg'alar tez orada e'lon qilinadi.",
  winnerNote: "G'oliblar konkurs oxirida shu botda e'lon qilinadi.",
  accepted: (code: string, extra: string) => `<b>Tabriklaymiz, siz konkurs ishtirokchisiz!</b>\n\nIshtirokchi raqamingiz: <b>${code}</b>\n\n${extra}`,
  banned: "Kechirasiz, siz konkursda qatnasha olmaysiz.",
  unknown: 'Quyidagi tugmalardan birini tanlang.',
  statusActive: 'Ishtirokchi',
  statusCancelled: 'Bekor qilingan',
  statusPending: 'Rasm yuborilmagan',
  statusNew: "Ro'yxatdan o'tmagan",
  revoked: (code: string, note: string) => `Ishtirokingiz (${code}) bekor qilindi.${note ? `\nSabab: ${note}` : ''}`,
  restored: (code: string) => `Ishtirokingiz (${code}) qayta tiklandi.`,
  deleted: (code: string) => `Ishtirokingiz (${code}) o'chirildi. Xohlasangiz, BARFF mahsulotini qaytadan rasmga olib, yana qatnashishingiz mumkin.`,
} as const;
