import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, errText, getCaptureToken, getMe, sendPhoto, type AppState } from './api';
import { Camera } from './Camera';
import { IAlert, IArrow, IBox, ICamera, ICheck, IRetake, IScreen } from './icons';
import { closeApp, haptic } from './tg';

type View =
  | { k: 'loading' }
  | { k: 'error'; msg: string }
  | { k: 'info'; title: string; msg: string }
  | { k: 'camera' }
  | { k: 'camerr'; kind: 'denied' | 'nocam' | 'other' }
  | { k: 'preview'; blob: Blob; url: string; sending: boolean; err?: string }
  | { k: 'done'; code: string; url: string | null; at: string };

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

  const onShot = useCallback((blob: Blob, url: string) => setView({ k: 'preview', blob, url, sending: false }), []);
  const onCamErr = useCallback((kind: 'denied' | 'nocam' | 'other') => setView({ k: 'camerr', kind }), []);

  const retake = () => {
    if (view.k === 'preview') URL.revokeObjectURL(view.url);
    setView({ k: 'camera' });
  };

  const submit = async () => {
    if (view.k !== 'preview' || view.sending) return;
    const cur = view;
    setView({ ...cur, sending: true, err: undefined });
    try {
      if (!token.current || Date.now() - token.current.at > 4 * 60_000) token.current = { t: (await getCaptureToken()).token, at: Date.now() };
      const t = token.current.t;
      token.current = null;
      const r = await sendPhoto(cur.blob, t);
      haptic('success');
      setView({ k: 'done', code: r.code, url: cur.url, at: r.createdAt });
    } catch (e) {
      haptic('error');
      if (e instanceof ApiError && e.code === 'already') { load(); return; }
      if (e instanceof ApiError && ['closed', 'paused', 'not_registered', 'banned'].includes(e.code)) { load(); return; }
      setView({ ...cur, sending: false, err: errText(e) });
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
      return (
        <div className="screen black">
          <div className="pvimg"><img src={view.url} alt="Olingan rasm" /></div>
          <div className="sheet">
            <div className="grab" />
            <h4>Rasm tayyor</h4>
            <p>Mahsulot aniq ko'rinsa, «Yuborish» ni bosing — rasm darhol yuboriladi.</p>
            <div className="chk">
              <div><span className="ck g"><IBox size={14} color="var(--g700)" sw={2.6} /></span>BARFF mahsuloti aniq ko'rinsin</div>
              <div><span className="ck o"><IScreen size={14} color="var(--or)" sw={2.6} /></span>Ekrandan yoki rasm ustidan olinmasin</div>
            </div>
            {view.err && <div className="err" role="alert">{view.err}</div>}
            <div className="btns">
              <button className="b2 s" onClick={retake} disabled={view.sending}><IRetake size={18} sw={2.4} />Qayta olish</button>
              <button className="b2 p" onClick={() => void submit()} disabled={view.sending}>
                {view.sending ? <><span className="spin sm" />Tekshirilmoqda</> : <>Yuborish<IArrow size={18} sw={2.6} /></>}
              </button>
            </div>
          </div>
        </div>
      );
    case 'done':
      return (
        <div className="screen ok">
          <span className="conf c1" /><span className="conf c2" /><span className="conf c3" /><span className="conf c4" />
          <div className="big"><span><ICheck size={40} color="#fff" sw={3} /></span></div>
          <h2>Siz ishtirokchisiz!</h2>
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
            {!view.url && <p className="cardnote">Belgi qo'yilgan rasmingiz botga yuborilgan.</p>}
          </div>
          <div className="okb"><button className="b2 p" onClick={closeApp}>Botga qaytish</button></div>
        </div>
      );
  }
}
