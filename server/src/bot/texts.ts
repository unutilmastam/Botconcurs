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
  subscribed: "Obuna bo'ldim — chiptani olish",
  socials: 'Sahifalar',
  getTicket: 'Chiptani olish',
} as const;
/** Eski klaviatura yozuvlari ham tanilsin. */
const OLD: Partial<Record<keyof typeof LABEL, string[]>> = {
  profile: ['Mening profilim', '👤 Mening profilim'],
  mine: ['Ishtirokim', '🎫 Ishtirokim'],
  subscribed: ["Obuna bo'ldim", "✅ Obuna bo'ldim"],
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
  getTicket: '🎫',
};
export type BtnKey = keyof typeof LABEL;
export const BTN = Object.fromEntries(
  (Object.keys(LABEL) as BtnKey[]).map((k) => [k, `${ICON[k]} ${LABEL[k]}`]),
) as Record<BtnKey, string>;
export const isBtn = (text: string, k: BtnKey): boolean => text === BTN[k] || text === LABEL[k] || (OLD[k]?.includes(text) ?? false);

export const T = {
  pressJoin: "Konkursda qatnashish uchun pastdagi <b>«🎁 Konkursda qatnashish»</b> tugmasini bosing.",
  photoStep: "📸 <b>Oxirgi qadam</b> — BARFF mahsulotini jonli rasmga oling.",
  ticketStep: "🎉 <b>Rasmingiz qabul qilindi!</b>\n\nKonkurs chiptangizni olish uchun pastdagi <b>«🎫 Chiptani olish»</b> tugmasini bosing.",
  statusNoTicket: 'Chipta olinmagan',
  subsHint: "Hammasiga obuna bo'lgach, pastdagi <b>«✅ Obuna bo'ldim — chiptani olish»</b> tugmasini bosing.",
  notInChannel: (ch: string) => `Siz hali ${ch} kanaliga obuna bo'lmagansiz. Yuqoridagi «Telegram kanal» tugmasi orqali obuna bo'ling, so'ng yana pastdagi tugmani bosing.`,
  socials: "📣 <b>BARFF sahifalari</b>\n\nBizni kuzatib boring — yangiliklar va sovg'alar shu yerda:",
  noSocials: "Sahifalarimiz tez orada qo'shiladi.",
  subsThanks: "Rahmat! Obuna shartlari bajarildi ✅",
  ticketSoon: "Rahmat! Chiptangiz tayyorlanmoqda — bir necha soniyada shu yerga keladi 🎫",
  subsForTicket: "🎫 <b>Chiptani olish</b>",
  askName: '<b>1 / 2</b>\nIsm va familiyangizni yozib yuboring:',
  badName: "Ism va familiyani to'g'ri yozing (masalan: Aziz Karimov).",
  askPhone: "<b>2 / 2</b>\nTelefon raqamingizni yuboring — pastdagi <b>«Raqamni yuborish»</b> tugmasini bosing.",
  phoneOnlyButton: "Raqamni qo'lda yozmang — pastdagi <b>«Raqamni yuborish»</b> tugmasini bosing.",
  notOwnPhone: "Faqat o'zingizning raqamingizni yuboring — pastdagi tugma orqali.",
  phoneTaken: "Bu raqam boshqa Telegram akkauntida ro'yxatdan o'tgan. Har bir raqam bilan faqat bir marta qatnashish mumkin.",
  registered: (name: string) =>
    `<b>Rahmat, ${name}!</b> Oxirgi qadam qoldi.\n\nBARFF mahsulotini qo'lingizga oling va <b>jonli rasmga</b> tushing. Ishtirokchi raqamingiz rasm yuborilgandan so'ng beriladi.`,
  takePhoto: "Pastdagi <b>«📸 Rasmga olish»</b> tugmasini bosing — kamera ochiladi.",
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
  deleted: (code: string) => `Ishtirokingiz (${code}) o'chirildi. Xohlasangiz, qaytadan ro'yxatdan o'tib qatnashishingiz mumkin — pastdagi <b>«🎁 Konkursda qatnashish»</b> tugmasini bosing.`,
} as const;
