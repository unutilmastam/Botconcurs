/** Telegram Bot API — faqat kerakli usullar. Token hech qachon frontendga chiqmaydi. */
export class TgError extends Error {
  constructor(public method: string, public code: number, public description: string, public retryAfter: number | null) {
    super(`${method}: ${code} ${description}`);
  }
}

export type TgMessage = {
  message_id: number;
  chat: { id: number; type: string };
  photo?: { file_id: string; file_unique_id: string; width: number; height: number; file_size?: number }[];
};

export class TgApi {
  constructor(private base: string, private tokenValue: string, private timeoutMs = 20_000) {}

  private url(method: string): string { return `${this.base}/bot${this.tokenValue}/${method}`; }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    try {
      return await this.raw<T>(method, params);
    } catch (e) {
      // K15: tugma rangi (`style`) tanilmasa — rangsiz qayta yuboriladi (xabar yo'qolmasin)
      if (e instanceof TgError && e.code === 400 && params.reply_markup && JSON.stringify(params.reply_markup).includes('"style"')) {
        return this.raw<T>(method, { ...params, reply_markup: JSON.parse(JSON.stringify(params.reply_markup, (k, v: unknown) => (k === 'style' ? undefined : v))) as unknown });
      }
      throw e;
    }
  }

  private async raw<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const res = await fetch(this.url(method), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.parse<T>(method, res);
  }

  /** Rasm (Buffer) yuborish — multipart. */
  async sendPhotoFile(chatId: string | number, jpeg: Buffer, caption?: string, extra: Record<string, unknown> = {}): Promise<TgMessage> {
    const fd = new FormData();
    fd.set('chat_id', String(chatId));
    if (caption) { fd.set('caption', caption); fd.set('parse_mode', 'HTML'); }
    for (const [k, v] of Object.entries(extra)) fd.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    fd.set('photo', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'photo.jpg');
    const res = await fetch(this.url('sendPhoto'), { method: 'POST', body: fd, signal: AbortSignal.timeout(60_000) });
    return this.parse<TgMessage>('sendPhoto', res);
  }

  /** file_id bo'yicha faylni yuklab olish (admin panelda ko'rsatish uchun, server orqali). */
  async download(fileId: string): Promise<{ data: Buffer; type: string }> {
    const f = await this.call<{ file_path?: string }>('getFile', { file_id: fileId });
    if (!f.file_path) throw new TgError('getFile', 404, 'file_path yo‘q', null);
    const res = await fetch(`${this.base}/file/bot${this.tokenValue}/${f.file_path}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new TgError('file', res.status, 'yuklab bo‘lmadi', null);
    return { data: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || 'image/jpeg' };
  }

  private async parse<T>(method: string, res: Response): Promise<T> {
    let j: { ok?: boolean; result?: T; error_code?: number; description?: string; parameters?: { retry_after?: number } } = {};
    try { j = await res.json() as typeof j; } catch { /* json emas */ }
    if (!j.ok) throw new TgError(method, j.error_code ?? res.status, j.description ?? 'xato', j.parameters?.retry_after ?? null);
    return j.result as T;
  }
}
