/** Bot matnlari (o'zbekcha). Admin o'zgartiradiganlari — sozlamalarda (settings.ts). */
export const BTN = {
  join: 'Konkursda qatnashish',
  profile: 'Mening profilim',
  mine: 'Ishtirokim',
  rules: 'Qoidalar',
  help: 'Yordam',
  sendPhone: 'Raqamni yuborish',
  cancel: 'Bekor qilish',
  camera: 'Rasmga olish',
} as const;

export const T = {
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
