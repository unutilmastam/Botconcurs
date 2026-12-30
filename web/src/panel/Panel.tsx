import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errText, exportHref, photoSrc, setOnAuthLost, type Broadcast, type Draw, type Me, type PStatus, type Participant, type Status } from './api';

/* ---------- SVG ikonkalar ---------- */
type IP = { size?: number };
const Svg = ({ size = 20, children }: IP & { children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const IChart = (p: IP) => <Svg {...p}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Svg>;
const IUsers = (p: IP) => <Svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></Svg>;
const ITrophy = (p: IP) => <Svg {...p}><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" /></Svg>;
const IMega = (p: IP) => <Svg {...p}><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12" /></Svg>;
const ISearch = (p: IP) => <Svg {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>;
const ILogout = (p: IP) => <Svg {...p}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></Svg>;
const IClose = (p: IP) => <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>;
const ICheck = (p: IP) => <Svg {...p}><path d="M5 12l5 5 9-10" /></Svg>;
const IAlert = (p: IP) => <Svg {...p}><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></Svg>;
const IBan = (p: IP) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></Svg>;
const IDownload = (p: IP) => <Svg {...p}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Svg>;
const IRefresh = (p: IP) => <Svg {...p}><path d="M20 12a8 8 0 1 1-2.3-5.7L20 8" /><path d="M20 3v5h-5" /></Svg>;
const ILock = (p: IP) => <Svg {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>;
const IImage = (p: IP) => <Svg {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></Svg>;
const IEye = (p: IP) => <Svg {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Svg>;

const STATUS: Record<PStatus, { label: string; cls: string }> = {
  active: { label: 'Tasdiqlangan', cls: 'ok' },
  suspicious: { label: 'Shubhali', cls: 'warn' },
  cancelled: { label: 'Bekor qilingan', cls: 'bad' },
};
const CONTEST: Record<Status['contest'], { label: string; cls: string }> = {
  open: { label: 'Faol — qabul qilinmoqda', cls: 'ok' },
  before: { label: 'Hali boshlanmagan', cls: 'warn' },
  after: { label: 'Yakunlangan', cls: 'mut' },
  paused: { label: "Vaqtincha to'xtatilgan", cls: 'bad' },
};
const tz = new Intl.DateTimeFormat('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const fmt = (s: string) => { const d = new Date(s.includes('T') || s.endsWith('Z') ? s : `${s.replace(' ', 'T')}Z`); return Number.isNaN(d.getTime()) ? s : tz.format(d).replace(',', ''); };
const num = (n: number) => n.toLocaleString('ru-RU').replace(/,/g, ' ');

/* ---------- umumiy holat bloklari ---------- */
function Loading({ rows = 3 }: { rows?: number }) {
  return <div className="sk-wrap" aria-busy="true" aria-label="Yuklanmoqda">{Array.from({ length: rows }, (_, i) => <div key={i} className="sk" />)}</div>;
}
function ErrorBox({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="state">
      <span className="state-ic bad"><IAlert size={26} /></span>
      <b>Ma'lumot yuklanmadi</b>
      <p>{errText(error)}</p>
      <button className="btn sec" onClick={retry}><IRefresh /> Qayta urinish</button>
    </div>
  );
}
function Empty({ icon, title, text }: { icon: ReactNode; title: string; text?: string }) {
  return <div className="state"><span className="state-ic">{icon}</span><b>{title}</b>{text ? <p>{text}</p> : null}</div>;
}
function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true); setError(null);
    fn().then((d) => { setData(d); setLoading(false); }, (e: unknown) => { setError(e); setLoading(false); });
  }, deps);
  useEffect(load, [load]);
  return { data, error, loading, reload: load };
}

/* ---------- kirish ---------- */
function Login({ onDone }: { onDone: () => void }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!login.trim() || !password) { setErr('Login va parolni kiriting.'); return; }
    setBusy(true); setErr('');
    try { await api.login(login.trim(), password); onDone(); } catch (x) { setErr(errText(x)); setBusy(false); }
  };
  return (
    <main className="login">
      <div className="login-hero">
        <img src="/app/logo-w.png" alt="BARFF" className="login-logo" />
        <h1>Konkurs paneli</h1>
        <p>Ishtirokchilarni kuzatish va tasdiqlash</p>
      </div>
      <form className="login-card" onSubmit={submit} noValidate>
        <label className="fld">
          <span>Login</span>
          <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="text" />
        </label>
        <label className="fld">
          <span>Parol</span>
          <div className="pw">
            <input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            <button type="button" className="pw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Parolni yashirish' : "Parolni ko'rsatish"}><IEye /></button>
          </div>
        </label>
        {err ? <div className="alert" role="alert">{err}</div> : null}
        <button className="btn pri wide" disabled={busy}>{busy ? <span className="spin" /> : <ILock />} Kirish</button>
        <p className="login-note">Login va parolni sizga konkurs administratori beradi.</p>
      </form>
    </main>
  );
}

/* ---------- umumiy ---------- */
function Overview() {
  const { data, error, loading, reload } = useLoad(api.status, []);
  if (loading && !data) return <Loading rows={4} />;
  if (error || !data) return <ErrorBox error={error} retry={reload} />;
  const c = data.counts;
  const max = Math.max(1, ...data.days.map((d) => d.count));
  const days: { date: string; count: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() + 5 * 3600_000 - i * 86400_000).toISOString().slice(0, 10);
    days.push({ date: d, count: data.days.find((x) => x.date === d)?.count ?? 0 });
  }
  const st = CONTEST[data.contest];
  return (
    <div className="stack">
      <section className="card hero">
        <div>
          <h2>{data.title}</h2>
          <span className={`badge ${st.cls}`}>{st.label}</span>
        </div>
        <button className="icon-btn" onClick={reload} aria-label="Yangilash"><IRefresh /></button>
      </section>
      <div className="stats">
        <Stat tone="g" icon={<ICheck />} value={c.active} label="Tasdiqlangan" sub={`+${num(c.last24h)} so'nggi 24 soatda`} />
        <Stat tone="b" icon={<IUsers />} value={c.registered} label="Ro'yxatdan o'tgan" sub={`${num(c.users)} botga kirgan`} />
        <Stat tone="o" icon={<IAlert />} value={c.suspicious} label="Shubhali" sub="ko'rib chiqish kerak" />
        <Stat tone="r" icon={<IBan />} value={c.cancelled} label="Bekor qilingan" sub={`${num(c.rejected24h)} rasm rad etildi (24 s)`} />
      </div>
      <section className="card">
        <h3>So'nggi 14 kun</h3>
        <div className="bars" role="img" aria-label="Kunlik ishtirokchilar grafigi">
          {days.map((d) => (
            <div key={d.date} className="bar-col" title={`${d.date}: ${d.count}`}>
              <span className="bar-v">{d.count || ''}</span>
              <div className="bar" style={{ height: `${Math.max(3, (d.count / max) * 100)}%` }} />
              <span className="bar-l">{d.date.slice(8)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
function Stat({ tone, icon, value, label, sub }: { tone: string; icon: ReactNode; value: number; label: string; sub: string }) {
  return (
    <div className="card stat">
      <span className={`stat-ic ${tone}`}>{icon}</span>
      <b>{num(value)}</b>
      <span className="stat-l">{label}</span>
      <span className="stat-s">{sub}</span>
    </div>
  );
}

/* ---------- ishtirokchilar ---------- */
function People({ me }: { me: Me }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | PStatus>('all');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Participant | null>(null);
  const { data, error, loading, reload } = useLoad(() => api.participants(query, status, page), [query, status, page]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  return (
    <div className="stack">
      <form className="search" onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(q.trim()); }} role="search">
        <ISearch />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Raqam, ism yoki telefon" aria-label="Qidirish" enterKeyHint="search" />
        {q ? <button type="button" className="icon-btn sm" aria-label="Tozalash" onClick={() => { setQ(''); setQuery(''); setPage(1); }}><IClose size={18} /></button> : null}
      </form>
      <div className="chips" role="tablist" aria-label="Holat bo'yicha">
        {(['all', 'active', 'suspicious', 'cancelled'] as const).map((s) => (
          <button key={s} role="tab" aria-selected={status === s} className={`chip ${status === s ? 'on' : ''}`} onClick={() => { setStatus(s); setPage(1); }}>
            {s === 'all' ? 'Hammasi' : STATUS[s].label}
          </button>
        ))}
        {me.perms.export ? <a className="chip dl" href={exportHref} download><IDownload size={16} /> Excel</a> : null}
      </div>
      {loading && !data ? <Loading rows={6} /> : error || !data ? <ErrorBox error={error} retry={reload} /> : data.items.length === 0 ? (
        <Empty icon={<IUsers size={26} />} title={query ? 'Hech narsa topilmadi' : "Hozircha ishtirokchilar yo'q"} text={query ? "Boshqa so'z bilan qidirib ko'ring." : undefined} />
      ) : (
        <>
          <div className="card list">
            <div className="list-h">Jami: <b>{num(data.total)}</b></div>
            {data.items.map((p) => (
              <button key={p.id} className="row" onClick={() => setOpen(p)}>
                <span className="row-code">{p.code}</span>
                <span className="row-main"><b>{p.name}</b><small>{p.phone}</small></span>
                <span className={`badge ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
              </button>
            ))}
          </div>
          {pages > 1 ? (
            <div className="pager">
              <button className="btn sec" disabled={page <= 1} onClick={() => setPage(page - 1)}>Oldingi</button>
              <span>{page} / {pages}</span>
              <button className="btn sec" disabled={page >= pages} onClick={() => setPage(page + 1)}>Keyingi</button>
            </div>
          ) : null}
        </>
      )}
      {open ? <ParticipantSheet p={open} canModerate={me.perms.moderate} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} /> : null}
    </div>
  );
}

function ParticipantSheet({ p, canModerate, onClose, onChanged }: { p: Participant; canModerate: boolean; onClose: () => void; onChanged: () => void }) {
  const [note, setNote] = useState(p.note ?? '');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState<PStatus | null>(null);
  const [err, setErr] = useState('');
  const [img, setImg] = useState<'load' | 'ok' | 'err'>('load');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    ref.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);
  const act = async (s: PStatus) => {
    if (s === 'cancelled' && !window.confirm(`${p.code} ishtirokini bekor qilasizmi?`)) return;
    setBusy(s); setErr('');
    try { await api.setStatus(p.id, s, note.trim(), notify); onChanged(); } catch (e) { setErr(errText(e)); setBusy(null); }
  };
  return (
    <div className="ovl" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={p.code} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <div className="sheet-h">
          <div><h3>{p.code}</h3><p>{p.name} · {p.phone}</p></div>
          <button className="icon-btn" onClick={onClose} aria-label="Yopish"><IClose /></button>
        </div>
        <div className="photo">
          {p.photoId ? (
            <>
              {img === 'load' ? <div className="sk photo-sk" /> : null}
              {img === 'err' ? <Empty icon={<IImage size={26} />} title="Rasm hali tayyor emas" text="Rasm navbatda — birozdan keyin qayta oching." /> : null}
              <img src={photoSrc(p.photoId)} alt={`${p.code} rasmi`} onLoad={() => setImg('ok')} onError={() => setImg('err')} style={{ display: img === 'ok' ? 'block' : 'none' }} />
            </>
          ) : <Empty icon={<IImage size={26} />} title="Rasm yo'q" />}
        </div>
        <dl className="facts">
          <div><dt>Holat</dt><dd><span className={`badge ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span></dd></div>
          <div><dt>Sana</dt><dd>{fmt(p.createdAt)}</dd></div>
          <div><dt>Ekran tekshiruvi</dt><dd>{p.screenScore === null ? '—' : `${p.screenScore.toFixed(1)} / 100`}</dd></div>
          <div><dt>Telegram</dt><dd>{p.username ? `@${p.username}` : '—'}</dd></div>
        </dl>
        {canModerate ? (
          <div className="mod">
            <label className="fld"><span>Izoh (sabab)</span><textarea rows={2} value={note} maxLength={250} onChange={(e) => setNote(e.target.value)} /></label>
            <label className="tgl"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /><span className="tgl-ui" /> Ishtirokchiga botda xabar berish</label>
            {err ? <div className="alert" role="alert">{err}</div> : null}
            <div className="mod-btns">
              <button className="btn ok" disabled={!!busy || p.status === 'active'} onClick={() => void act('active')}>{busy === 'active' ? <span className="spin" /> : <ICheck />} Tasdiqlash</button>
              <button className="btn warn" disabled={!!busy || p.status === 'suspicious'} onClick={() => void act('suspicious')}>{busy === 'suspicious' ? <span className="spin" /> : <IAlert />} Shubhali</button>
              <button className="btn bad" disabled={!!busy || p.status === 'cancelled'} onClick={() => void act('cancelled')}>{busy === 'cancelled' ? <span className="spin" /> : <IBan />} Bekor qilish</button>
            </div>
          </div>
        ) : <p className="ro">Sizda faqat ko'rish ruxsati bor.</p>}
      </div>
    </div>
  );
}

/* ---------- g'oliblar ---------- */
function Winners({ me }: { me: Me }) {
  const { data, error, loading, reload } = useLoad(api.draws, []);
  const [title, setTitle] = useState('Bosh sovrin');
  const [count, setCount] = useState(1);
  const [sus, setSus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm(`${count} ta g'olib tasodifiy aniqlanadi. Natija o'zgartirilmaydi. Davom etasizmi?`)) return;
    setBusy(true); setErr('');
    try { await api.runDraw(title.trim(), count, sus); reload(); } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  return (
    <div className="stack">
      {me.perms.draw ? (
        <form className="card" onSubmit={run}>
          <h3>G'olibni aniqlash</h3>
          <p className="muted">Tasodifiy (kriptografik) tanlov. Avval yutganlar qayta tanlanmaydi.</p>
          <label className="fld"><span>Sovrin nomi</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required minLength={2} /></label>
          <label className="fld"><span>Nechta g'olib</span><input type="number" inputMode="numeric" min={1} max={100} value={count} onChange={(e) => setCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} /></label>
          <label className="tgl"><input type="checkbox" checked={sus} onChange={(e) => setSus(e.target.checked)} /><span className="tgl-ui" /> Shubhalilar ham qatnashsin</label>
          {err ? <div className="alert" role="alert">{err}</div> : null}
          <button className="btn pri wide" disabled={busy || title.trim().length < 2}>{busy ? <span className="spin" /> : <ITrophy />} G'olibni aniqlash</button>
        </form>
      ) : null}
      {loading && !data ? <Loading /> : error || !data ? <ErrorBox error={error} retry={reload} /> : data.items.length === 0 ? (
        <Empty icon={<ITrophy size={26} />} title="Hali g'oliblar aniqlanmagan" />
      ) : data.items.map((d: Draw) => (
        <section key={d.id} className="card">
          <h3>{d.title}</h3>
          <p className="muted">{fmt(d.createdAt)} · {num(d.poolSize)} ishtirokchidan</p>
          <ol className="win">
            {d.winners.map((w) => <li key={w.code}><span className="place">{w.place}</span><b>{w.code}</b><span>{w.name}</span><small>{w.phone}</small></li>)}
          </ol>
        </section>
      ))}
    </div>
  );
}

/* ---------- e'lon ---------- */
function News() {
  const { data, error, loading, reload } = useLoad(api.broadcasts, []);
  const [text, setText] = useState('');
  const [aud, setAud] = useState('participants');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm('E\'lon botda yuboriladi. Davom etasizmi?')) return;
    setBusy(true); setErr('');
    try { await api.sendBroadcast(aud, text.trim()); setText(''); reload(); } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  return (
    <div className="stack">
      <form className="card" onSubmit={send}>
        <h3>Botda e'lon</h3>
        <label className="fld"><span>Kimga</span>
          <select value={aud} onChange={(e) => setAud(e.target.value)}>
            <option value="participants">Ishtirokchilarga</option>
            <option value="registered">Ro'yxatdan o'tganlarga</option>
            <option value="all">Botdagi hammaga</option>
          </select>
        </label>
        <label className="fld"><span>Matn</span><textarea rows={4} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} /></label>
        {err ? <div className="alert" role="alert">{err}</div> : null}
        <button className="btn pri wide" disabled={busy || text.trim().length < 2}>{busy ? <span className="spin" /> : <IMega />} Yuborish</button>
      </form>
      {loading && !data ? <Loading /> : error || !data ? <ErrorBox error={error} retry={reload} /> : data.items.length === 0 ? (
        <Empty icon={<IMega size={26} />} title="Hali e'lon yuborilmagan" />
      ) : (
        <div className="card list">
          {data.items.map((b: Broadcast) => (
            <div key={b.id} className="row static">
              <span className="row-main"><b className="clip">{b.text}</b><small>{fmt(b.createdAt)} · {num(b.sent)}/{num(b.total)} yuborildi{b.failed ? ` · ${num(b.failed)} xato` : ''}</small></span>
              <span className={`badge ${b.status === 'done' ? 'ok' : b.status === 'running' ? 'warn' : 'mut'}`}>{b.status === 'done' ? 'Tugadi' : b.status === 'running' ? 'Yuborilmoqda' : "To'xtatildi"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- asosiy ---------- */
type Tab = 'overview' | 'people' | 'winners' | 'news';
export function Panel() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'login' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<unknown>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const boot = useCallback(() => {
    setState('loading');
    api.me().then((m) => { setMe(m); setState('ready'); document.title = `${m.title} — Zavod paneli`; },
      (e: unknown) => { if ((e as { status?: number }).status === 401) setState('login'); else { setError(e); setState('error'); } });
  }, []);
  useEffect(() => { setOnAuthLost(() => { setMe(null); setState('login'); }); boot(); }, [boot]);

  if (state === 'loading') return <div className="boot"><img src="/app/logo-w.png" alt="BARFF" /><span className="spin lg" /></div>;
  if (state === 'login') return <Login onDone={boot} />;
  if (state === 'error' || !me) return <main className="wrap"><ErrorBox error={error} retry={boot} /></main>;

  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'overview', label: 'Umumiy', icon: <IChart /> },
    { id: 'people', label: 'Ishtirokchilar', icon: <IUsers /> },
    { id: 'winners', label: "G'oliblar", icon: <ITrophy /> },
    ...(me.perms.broadcast ? [{ id: 'news' as const, label: "E'lon", icon: <IMega /> }] : []),
  ];
  const logout = async () => { await api.logout().catch(() => undefined); setMe(null); setState('login'); };
  return (
    <div className="app">
      <header className="top">
        <img src="/app/logo-w.png" alt="BARFF" className="top-logo" />
        <div className="top-t"><b>{me.title}</b><span>{me.name}</span></div>
        <button className="icon-btn light" onClick={() => void logout()} aria-label="Chiqish"><ILogout /></button>
      </header>
      <nav className="tabs" aria-label="Bo'limlar">
        {tabs.map((t) => <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>{t.icon}<span>{t.label}</span></button>)}
      </nav>
      <main className="wrap">
        {tab === 'overview' ? <Overview /> : tab === 'people' ? <People me={me} /> : tab === 'winners' ? <Winners me={me} /> : <News />}
      </main>
    </div>
  );
}
