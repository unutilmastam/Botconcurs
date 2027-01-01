import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, checkPhoto, confirmSubs, errText, getCaptureToken, getMe, sendPhoto, type AppState, type SubLink } from './api';
import { Camera } from './Camera';
import { IAlert, IArrow, IBox, ICamera, ICheck, IClose, IInstagram, IRetake, IScan, IScreen, ISpark, ITelegram, ITicket, IYoutube } from './icons';
import { closeApp, haptic, openUrl } from './tg';

/** K14: rasm holati — tekshirilmoqda → o'tdi (yuborish) yoki rad etildi (qayta olish). */
type Phase = 'idle' | 'checking' | 'passed' | 'rejected' | 'sending';

const STEPS = ['Mahsulot qidirilmoqda', 'Jonli rasm ekanligi tekshirilmoqda', 'Sifat baholanmoqda', 'Yakuniy tekshiruv'];
const MIN_SCAN_MS = 2400;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type View =
  | { k: 'loading' }
  | { k: 'error'; msg: string }
  | { k: 'info'; title: string; msg: string }
  | { k: 'camera' }
  | { k: 'camerr'; kind: 'denied' | 'nocam' | 'other' }
  | { k: 'preview'; blob: Blob; url: string; phase: Phase; err?: string }
  | { k: 'subs'; links: SubLink[]; text: string; url: string | null; at: string }
  | { k: 'done'; code: string; url: string | null; at: string; ticket?: boolean };

const fmt = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 5 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} · ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};

export function App() {
  const [view, setView] = useState<View>({ k: 'loading' });
  const token = useRef<{ t: string; at: number } | null>(null);

  const apply = (s: AppState) => {
    if (s.status === 'ready') setView({ k: 'camera' });
    else if (s.status === 'participant') setView(s.cancelled
      ? { k: 'info', title: 'Ishtirok bekor qilingan', msg: `Raqam: ${s.code}. Batafsil ma'lumot botda.` }
      : { k: 'done', code: s.code, url: null, at: s.createdAt });
    else if (s.status === 'not_registered') setView({ k: 'info', title: "Avval ro'yxatdan o'ting", msg: "Botga qayting va «Konkursda qatnashish» tugmasini bosib, ism va telefon raqamingizni yuboring." });
    else if (s.status === 'subscribe') setView({ k: 'subs', links: s.links, text: s.message, url: null, at: new Date().toISOString() });
    else setView({ k: 'info', title: s.status === 'banned' ? 'Qatnashib bo‘lmaydi' : 'Konkurs faol emas', msg: s.message ?? errText(new ApiError(0, s.status)) });
  };

  const load = useCallback(() => {
    setView({ k: 'loading' });
    getMe().then(apply).catch((e) => setView({ k: 'error', msg: errText(e) }));
  }, []);
  useEffect(load, [load]);

  // kamera ochilganda — bir martalik ruxsat
  useEffect(() => {
    if (view.k !== 'camera') return;
    if (token.current && Date.now() - token.current.at < 4 * 60_000) return;
    getCaptureToken().then((r) => { token.current = { t: r.token, at: Date.now() }; }).catch((e) => {
      if (e instanceof ApiError && e.status === 409) load();
    });
  }, [view.k, load]);

  const onShot = useCallback((blob: Blob, url: string) => setView({ k: 'preview', blob, url, phase: 'idle' }), []);
  const onCamErr = useCallback((kind: 'denied' | 'nocam' | 'other') => setView({ k: 'camerr', kind }), []);

  const retake = () => {
    if (view.k === 'preview') URL.revokeObjectURL(view.url);
    setView({ k: 'camera' });
  };

  const freshToken = async () => {
    if (!token.current || Date.now() - token.current.at > 4 * 60_000) token.current = { t: (await getCaptureToken()).token, at: Date.now() };
    return token.current.t;
  };
  const stateErr = (e: unknown) =>
    e instanceof ApiError && ['already', 'closed', 'paused', 'not_registered', 'banned', 'subscribe'].includes(e.code);

  /** "Tekshirish": skaner animatsiyasi kamida MIN_SCAN_MS davom etadi. */
  const check = async () => {
    if (view.k !== 'preview' || view.phase !== 'idle') return;
    const cur = view;
    setView({ ...cur, phase: 'checking', err: undefined });
    haptic('light');
    const started = Date.now();
    try {
      await checkPhoto(cur.blob, await freshToken());
      await wait(Math.max(0, MIN_SCAN_MS - (Date.now() - started)));
      haptic('success');
      setView({ ...cur, phase: 'passed', err: undefined });
    } catch (e) {
      if (stateErr(e)) { load(); return; }
      await wait(Math.max(0, MIN_SCAN_MS - (Date.now() - started)));
      haptic('error');
      if (e instanceof ApiError && e.code === 'token') token.current = null;
      setView({ ...cur, phase: 'rejected', err: errText(e) });
    }
  };

  const submit = async () => {
    if (view.k !== 'preview' || view.phase !== 'passed') return;
    const cur = view;
    setView({ ...cur, phase: 'sending', err: undefined });
    try {
      const t = await freshToken();
      token.current = null;
      const r = await sendPhoto(cur.blob, t);
      haptic('success');
      // K17: chipta uchun avval obuna
      if (r.subscribe || !r.code) setView({ k: 'subs', links: r.subscribe?.links ?? [], text: r.subscribe?.text ?? '', url: cur.url, at: r.createdAt });
      else setView({ k: 'done', code: r.code, url: cur.url, at: r.createdAt, ticket: true });
    } catch (e) {
      haptic('error');
      if (stateErr(e)) { load(); return; }
      setView({ ...cur, phase: 'rejected', err: errText(e) });
    }
  };

  switch (view.k) {
    case 'loading':
      return <div className="screen dark center"><img src={`${import.meta.env.BASE_URL}logo-w.png`} alt="BARFF" className="logo pulse" /></div>;
    case 'error':
    case 'info':
      return (
        <div className="screen dark center pad">
          <div className="infoic"><IAlert size={34} color="#FFB37A" /></div>
          <h2>{view.k === 'error' ? 'Xatolik' : view.title}</h2>
          <p className="s2">{view.msg}</p>
          <div className="okb">
            {view.k === 'error' && <button className="b2 p" onClick={load}>Qayta urinish</button>}
            <button className="b2 g" onClick={closeApp}>Botga qaytish</button>
          </div>
        </div>
      );
    case 'camerr':
      return (
        <div className="screen dark center pad">
          <div className="infoic"><ICamera size={34} color="#7FD9A8" /></div>
          <h2>{view.kind === 'denied' ? 'Kameraga ruxsat bering' : 'Kamera ochilmadi'}</h2>
          <p className="s2">{view.kind === 'denied'
            ? "Telegram'ga kameradan foydalanish uchun ruxsat bering: telefon Sozlamalari → Telegram → Kamera. Keyin «Qayta urinish» ni bosing."
            : "Kamera topilmadi yoki band. Boshqa ilovalarni yopib, qayta urinib ko'ring."}</p>
          <div className="okb">
            <button className="b2 p" onClick={() => setView({ k: 'camera' })}>Qayta urinish</button>
            <button className="b2 g" onClick={closeApp}>Botga qaytish</button>
          </div>
        </div>
      );
    case 'camera':
      return <div className="screen black"><Camera onShot={onShot} onError={onCamErr} /></div>;
    case 'preview':
      return <Preview v={view} onCheck={() => void check()} onSend={() => void submit()} onRetake={retake} />;
    case 'subs':
      return <Subs v={view} onDone={(code, at) => { haptic('success'); if (code) setView({ k: 'done', code, url: view.url, at: at ?? view.at, ticket: true }); else load(); }} />;
    case 'done':
      return (
        <div className="screen ok">
          <span className="conf c1" /><span className="conf c2" /><span className="conf c3" /><span className="conf c4" />
          <div className="big"><span><ICheck size={40} color="#fff" sw={3} /></span></div>
          <h2>{view.ticket ? 'Chiptangiz tayyor!' : 'Siz ishtirokchisiz!'}</h2>
          <p className="s2">Rasmingiz qabul qilindi. G'oliblar konkurs oxirida e'lon qilinadi.</p>
          <div className="card">
            <small>ISHTIROKCHI RAQAMINGIZ</small>
            <div className="code">{view.code}</div>
            {view.url && (
              <div className="wm">
                <img src={view.url} alt="" />
                <div className="wmb"><img src={`${import.meta.env.BASE_URL}logo-w.png`} alt="" /><div><b>{view.code}</b><span>{fmt(view.at)} · jonli kamera</span></div></div>
              </div>
            )}
            {view.ticket
              ? <p className="cardnote tk"><ITicket size={18} color="var(--g700)" sw={2.2} />Raqamli chiptangiz botga yuborildi.</p>
              : !view.url && <p className="cardnote">Belgi qo'yilgan rasmingiz botga yuborilgan.</p>}
          </div>
          <div className="okb"><button className="b2 p" onClick={closeApp}>Botga qaytish</button></div>
        </div>
      );
  }
}

const NET: Record<SubLink['kind'], { name: string; hint: string; cls: string; Icon: (p: { size?: number }) => React.ReactElement }> = {
  telegram: { name: 'Telegram kanal', hint: 'Kanalga «Obuna bo‘lish»', cls: 'tgm', Icon: ITelegram },
  instagram: { name: 'Instagram', hint: 'Sahifaga «Obuna bo‘lish»', cls: 'ins', Icon: IInstagram },
  youtube: { name: 'YouTube', hint: 'Kanalga «Obuna bo‘lish»', cls: 'ytb', Icon: IYoutube },
};

/** K17: chipta uchun obuna — har bir sahifa tugmasi, hammasi ochilgach «Obuna bo'ldim». */
function Subs({ v, onDone }: { v: Extract<View, { k: 'subs' }>; onDone: (code: string | null, at: string | null) => void }) {
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const all = v.links.every((l) => opened.has(l.kind));
  const confirm = async () => {
    setBusy(true); setErr('');
    try {
      const r = await confirmSubs();
      onDone(r.code, r.createdAt);
    } catch (e) {
      haptic('error');
      setErr(errText(e));
    } finally { setBusy(false); }
  };
  return (
    <div className="screen dark subs">
      <div className="subsin">
        <div className="tkic"><ITicket size={38} color="#fff" sw={2} /></div>
        <h2>Chiptangizni oling</h2>
        <p className="s2">{v.text || "Konkurs chiptasini olish uchun quyidagi sahifalarimizga obuna bo'ling."}</p>
        <div className="nets">
          {v.links.map((l, i) => {
            const n = NET[l.kind];
            const done = opened.has(l.kind);
            return (
              <button key={l.kind} className={`net ${n.cls}${done ? ' on' : ''}`} style={{ animationDelay: `${i * 0.08}s` }}
                onClick={() => { haptic('light'); setOpened((o) => new Set(o).add(l.kind)); openUrl(l.url); }}>
                <span className="nic"><n.Icon size={26} /></span>
                <span className="ntx"><b>{n.name}</b><small>{done ? 'Ochildi' : n.hint}</small></span>
                <span className="nst">{done ? <ICheck size={18} color="#fff" sw={3} /> : <IArrow size={18} color="#fff" sw={2.6} />}</span>
              </button>
            );
          })}
        </div>
        {err && <div className="err" role="alert">{err}</div>}
      </div>
      <div className="okb">
        <button className="b2 p glow" disabled={!all || busy} onClick={() => void confirm()}>
          {busy ? <><span className="spin sm" />Tekshirilmoqda</> : <><ICheck size={18} color="#fff" sw={3} />Obuna bo'ldim — chiptani olish</>}
        </button>
        {!all && <p className="subsh">Avval hamma sahifani ochib, obuna bo'ling</p>}
      </div>
    </div>
  );
}

/** K14: tekshiruv sahnasi — skaner, zarrachalar; natija: o'tdi (yashil nishon) yoki rad etildi (qizil, sabab). */
function Preview({ v, onCheck, onSend, onRetake }: { v: Extract<View, { k: 'preview' }>; onCheck: () => void; onSend: () => void; onRetake: () => void }) {
  const [step, setStep] = useState(0);
  const scanning = v.phase === 'checking';
  useEffect(() => {
    if (!scanning) { setStep(0); return; }
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), MIN_SCAN_MS / STEPS.length);
    return () => clearInterval(t);
  }, [scanning]);
  const fx = v.phase === 'passed' || v.phase === 'sending' ? 'pass' : v.phase === 'rejected' ? 'fail' : scanning ? 'scan' : '';
  return (
    <div className="screen black">
      <div className={`pvimg ${fx}`}>
        <img src={v.url} alt="Olingan rasm" />
        {scanning && (
          <div className="scan" aria-hidden>
            <div className="scan-grid" />
            <div className="scan-line" />
            <div className="scan-frame"><i /><i /><i /><i /></div>
            {Array.from({ length: 14 }, (_, i) => <span key={i} className="pt" style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.22}s` }} />)}
            <div className="scan-orb"><span className="ring r1" /><span className="ring r2" /><IScan size={30} color="#fff" sw={2.2} /></div>
          </div>
        )}
        {fx === 'pass' && (
          <div className="verdict ok" aria-hidden>
            <span className="ripple" /><span className="ripple d2" />
            {Array.from({ length: 10 }, (_, i) => <span key={i} className="spark" style={{ transform: `rotate(${i * 36}deg) translateY(-78px)`, animationDelay: `${0.15 + (i % 5) * 0.05}s` }}><ISpark size={18} color="#FFD43B" sw={0} /></span>)}
            <span className="badge"><ICheck size={46} color="#fff" sw={3.2} /></span>
            <span className="stamp">TEKSHIRUVDAN O‘TDI</span>
          </div>
        )}
        {fx === 'fail' && (
          <div className="verdict no" aria-hidden>
            <span className="ripple" />
            <span className="badge"><IClose size={44} color="#fff" sw={3.4} /></span>
            <span className="stamp">RAD ETILDI</span>
          </div>
        )}
      </div>
      <div className="sheet" aria-live="polite">
        <div className="grab" />
        {v.phase === 'idle' && <>
          <h4>Rasm tayyor</h4>
          <p>Mahsulot aniq ko'rinsa, «Tekshirish» ni bosing.</p>
          <div className="chk">
            <div><span className="ck g"><IBox size={14} color="var(--g700)" sw={2.6} /></span>BARFF mahsuloti aniq ko'rinsin</div>
            <div><span className="ck o"><IScreen size={14} color="var(--or)" sw={2.6} /></span>Ekrandan yoki rasm ustidan olinmasin</div>
          </div>
          <div className="btns">
            <button className="b2 s" onClick={onRetake}><IRetake size={18} sw={2.4} />Qayta olish</button>
            <button className="b2 p" onClick={onCheck}><IScan size={18} sw={2.6} />Tekshirish</button>
          </div>
        </>}
        {scanning && <>
          <h4 className="shim">Surat tekshirilmoqda…</h4>
          <p key={step} className="stepx">{STEPS[step]}</p>
          <div className="bar"><span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
        </>}
        {(v.phase === 'passed' || v.phase === 'sending') && <>
          <h4 className="okt">Ajoyib! Surat tekshiruvdan o'tdi</h4>
          <p>Endi «Yuborish» ni bosing — ishtirokchi raqamingiz darhol beriladi.</p>
          <div className="btns one">
            <button className="b2 p glow" onClick={onSend} disabled={v.phase === 'sending'}>
              {v.phase === 'sending' ? <><span className="spin sm" />Yuborilmoqda</> : <>Yuborish<IArrow size={18} sw={2.6} /></>}
            </button>
          </div>
        </>}
        {v.phase === 'rejected' && <>
          <h4 className="not">Surat rad etildi</h4>
          <div className="err" role="alert"><b>Sabab:</b> {v.err}</div>
          <div className="btns one">
            <button className="b2 p" onClick={onRetake}><IRetake size={18} sw={2.4} />Qayta rasmga olish</button>
          </div>
        </>}
      </div>
    </div>
  );
}
