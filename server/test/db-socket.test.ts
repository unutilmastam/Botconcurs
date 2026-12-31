import { describe, expect, it } from 'vitest';
import { localSocket } from '../src/db.js';

describe('localSocket', () => {
  const has = (p: string) => p === '/var/lib/mysql/mysql.sock';
  it('localhost → socket', () => {
    expect(localSocket('mysql://u:p@localhost:3306/d', has)).toBe('/var/lib/mysql/mysql.sock');
    expect(localSocket('mysql://u:p%40@localhost/d', has)).toBe('/var/lib/mysql/mysql.sock');
    expect(localSocket('mysql://u:p@127.0.0.1/d', has)).toBeUndefined();
  });
  it('tashqi host yoki aniq sozlama → tegmaydi', () => {
    expect(localSocket('mysql://u:p@db.example.com/d', has)).toBeUndefined();
    expect(localSocket('mysql://u:p@localhost/d?socketPath=/x.sock', has)).toBeUndefined();
    expect(localSocket('mysql://u:p@localhost/d', () => false)).toBeUndefined();
  });
});
