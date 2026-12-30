import { useCallback, useEffect, useRef, useState } from 'react';
import { haptic } from './tg';
import { IFlash, IFlashOff, ILock, ISwitch } from './icons';

type Props = { onShot: (blob: Blob, url: string) => void; onError: (kind: 'denied' | 'nocam' | 'other') => void };

type TorchCaps = MediaTrackCapabilities & { torch?: boolean; zoom?: { min: number; max: number } };

/** Faqat jonli kamera: galereyadan tanlash imkoni yo'q (input[type=file] ishlatilmaydi). */
export function Camera({ onShot, onError }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [zooms, setZooms] = useState<number[]>([]);
  const [zoom, setZoom] = useState(1);
  const [flashFx, setFlashFx] = useState(false);
  const [multi, setMulti] = useState(true);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };

  useEffect(() => {
    let alive = true;
    setReady(false);
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { onError('nocam'); return; }
      try {
        stop();
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        });
        if (!alive) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play().catch(() => undefined);
        const track = s.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as TorchCaps;
        setTorch(caps.torch ? false : null);
        if (caps.zoom && caps.zoom.max >= 2) setZooms([1, 2, ...(caps.zoom.max >= 3 ? [3] : [])]); else setZooms([]);
        setZoom(1);
        const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        setMulti(devs.filter((d) => d.kind === 'videoinput').length !== 1);
        setReady(true);
      } catch (e) {
        const name = (e as { name?: string }).name;
        onError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'nocam' : 'other');
      }
    })();
    return () => { alive = false; stop(); };
  }, [facing, onError]);

  const track = () => stream.current?.getVideoTracks()[0];

  const toggleTorch = async () => {
    const t = track();
    if (!t || torch === null) return;
    try { await t.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); haptic('light'); } catch { setTorch(null); }
  };
  const setZoomLevel = async (z: number) => {
    const t = track();
    if (!t) return;
    try { await t.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }); setZoom(z); haptic('light'); } catch { /* qo'llamaydi */ }
  };

  const shoot = useCallback(() => {
    const v = video.current;
    if (!v || !ready || !v.videoWidth) return;
    haptic('medium');
    setFlashFx(true);
    setTimeout(() => setFlashFx(false), 180);
    const c = document.createElement('canvas');
    const scale = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const g = c.getContext('2d')!;
    if (facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => {
      if (!b) return;
      stop();
      onShot(b, URL.createObjectURL(b));
    }, 'image/jpeg', 0.92);
  }, [ready, facing, onShot]);

  return (
    <div className="cam">
      <video ref={video} playsInline muted autoPlay className={facing === 'user' ? 'mirror' : ''} />
      <div className="vign" />
      {flashFx && <div className="flashfx" />}
      <div className="ov">
        <div className="pill live"><span className="rec" />JONLI</div>
        <div className="frame"><i /><i /><i /><i /></div>
        <div className="hint">Mahsulotni ramkaga joylang — yorlig'i ko'rinsin</div>
        <div className="bot">
          {zooms.length > 0 && (
            <div className="zoom">{zooms.map((z) => (
              <button key={z} className={z === zoom ? 'on' : ''} onClick={() => void setZoomLevel(z)} aria-label={`${z}x`}>{z}×</button>
            ))}</div>
          )}
          <div className="ctl">
            <button className="rb" onClick={() => void toggleTorch()} disabled={torch === null} aria-label="Chaqnoq">
              {torch ? <IFlash color="#FFD43B" /> : <IFlashOff />}
            </button>
            <button className="sh" onClick={shoot} disabled={!ready} aria-label="Rasmga olish" />
            <button className="rb" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} disabled={!multi} aria-label="Kamerani almashtirish">
              <ISwitch />
            </button>
          </div>
          <div className="lock"><ILock size={13} sw={2.4} />Faqat jonli rasm · galereyadan yuklab bo'lmaydi</div>
        </div>
      </div>
      {!ready && <div className="camload"><span className="spin" /></div>}
    </div>
  );
}
