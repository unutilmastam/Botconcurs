import type { Conn } from './db.js';
import { one, run } from './db.js';

export type UserRow = {
  id: number; tg_id: number; username: string | null; first_name: string | null; last_name: string | null;
  full_name: string | null; phone: string | null; state: string; registered_at: Date | null; banned: number; bot_blocked: number;
  /** K15: obuna shartlarini tasdiqlagan vaqt. */
  subs_ok_at?: Date | null;
};
export type ParticipantRow = { id: number; user_id: number; seq: number; code: string; status: 'active' | 'suspicious' | 'cancelled'; created_at: Date; note: string | null; ticket_sent_at?: Date | null };

export type TgFrom = { id: number; username?: string; first_name?: string; last_name?: string; language_code?: string };

/** Telegram foydalanuvchisini yaratadi yoki ma'lumotini yangilaydi. */
export async function upsertUser(c: Conn, f: TgFrom): Promise<UserRow> {
  await run(c,
    `INSERT INTO users (tg_id, username, first_name, last_name, lang, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'new', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))
     ON DUPLICATE KEY UPDATE username = VALUES(username), first_name = VALUES(first_name), last_name = VALUES(last_name),
       lang = VALUES(lang), bot_blocked = 0, updated_at = UTC_TIMESTAMP(3)`,
    [f.id, f.username?.slice(0, 64) ?? null, f.first_name?.slice(0, 128) ?? null, f.last_name?.slice(0, 128) ?? null, f.language_code?.slice(0, 8) ?? null]);
  return (await userByTg(c, f.id))!;
}

export const userByTg = (c: Conn, tgId: number): Promise<UserRow | null> => one<UserRow>(c, 'SELECT * FROM users WHERE tg_id = ?', [tgId]);
export const participantOf = (c: Conn, userId: number): Promise<ParticipantRow | null> =>
  one<ParticipantRow>(c, 'SELECT * FROM participants WHERE user_id = ?', [userId]);

export async function setState(c: Conn, userId: number, state: string, extra: Record<string, unknown> = {}): Promise<void> {
  const keys = Object.keys(extra);
  await run(c, `UPDATE users SET state = ?, ${keys.map((k) => `${k} = ?`).join(', ')}${keys.length ? ',' : ''} updated_at = UTC_TIMESTAMP(3) WHERE id = ?`,
    [state, ...keys.map((k) => extra[k]), userId]);
}
