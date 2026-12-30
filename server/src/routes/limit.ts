/** Oddiy xotiradagi chegara (bitta jarayon uchun yetarli — cPanel'da bitta Node jarayoni). */
export class RateLimit {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}
  take(key: string, now = Date.now()): boolean {
    const xs = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (xs.length >= this.max) { this.hits.set(key, xs); return false; }
    xs.push(now);
    this.hits.set(key, xs);
    if (this.hits.size > 20_000) this.hits.clear();
    return true;
  }
}
