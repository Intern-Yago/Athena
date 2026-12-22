import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, Flashlight, ImageUp } from 'lucide-react';

// Leitura igual à do bipper (~/Documentos/bipper/index.html):
// - abre em tela cheia, por cima de tudo (o campo de texto não fica na frente);
// - escolhe a câmera traseira principal (evita grande-angular/macro, que não focam de perto) e lembra a escolha;
// - zoom inicial 1,5x quando o aparelho deixa, tocar no vídeo foca, lanterna;
// - BarcodeDetector nativo quando existe; senão ZXing lendo só a faixa central;
// - "Tirar foto" quando a câmera ao vivo não lê.
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code'];
const ZXING_URL = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';
const CAM_KEY = 'crm_stock_camera';

let zxingPromise = null;
function loadZxing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  if (zxingPromise) return zxingPromise;
  zxingPromise = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = ZXING_URL;
    s.onload = () => ok(window.ZXing);
    s.onerror = () => { zxingPromise = null; no(new Error('ZXing não carregou')); };
    document.head.appendChild(s);
  });
  return zxingPromise;
}

let detectorPromise = null;
function getDetector() {
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    if (!('BarcodeDetector' in window)) return null;
    try {
      const sup = await window.BarcodeDetector.getSupportedFormats();
      const f = FORMATS.filter((x) => sup.includes(x));
      return f.length ? new window.BarcodeDetector({ formats: f }) : null;
    } catch (_) { return null; }
  })();
  return detectorPromise;
}

async function makeDecoder() {
  const det = await getDetector();
  if (det) {
    return {
      native: true,
      decode: async (video) => {
        const r = await det.detect(video);
        return r && r.length ? r[0].rawValue : null;
      },
    };
  }
  const Z = await loadZxing();
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS,
    ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'CODE_39', 'CODE_93', 'ITF', 'CODABAR', 'QR_CODE']
      .map((k) => Z.BarcodeFormat[k]).filter((v) => v !== undefined));
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);
  const cv = document.createElement('canvas');
  const cx = cv.getContext('2d', { willReadFrequently: true });
  return {
    native: false,
    decode: async (video) => {
      const W = video.videoWidth;
      const H = video.videoHeight;
      const cw = Math.round(W * 0.84);
      const ch = Math.round(H * 0.4);
      const k = Math.min(1, 1280 / cw);
      cv.width = Math.round(cw * k);
      cv.height = Math.round(ch * k);
      cx.drawImage(video, Math.round((W - cw) / 2), Math.round((H - ch) / 2), cw, ch, 0, 0, cv.width, cv.height);
      try {
        return reader.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText();
      } catch (_) {
        return null;
      }
    },
  };
}

// Câmera traseira principal: a "camera 0" do Android; fora isso, a primeira que não seja grande-angular/tele/macro.
function pickBack(list) {
  const bad = /ultra|grande.?angular|ultra.?angular|wide.?angle|tele|macro|depth|profund/i;
  const back = list.filter((d) => /back|rear|traseira|environment|trás/i.test(d.label));
  const pool = back.length ? back : list;
  return pool.find((d) => /camera2 0\b|camera 0\b/i.test(d.label)) || pool.find((d) => !bad.test(d.label)) || pool[0];
}

const readSaved = () => { try { return localStorage.getItem(CAM_KEY) || ''; } catch (_) { return ''; } };
const save = (id) => { try { localStorage.setItem(CAM_KEY, id); } catch (_) { /* opcional */ } };

export default function CameraScanner({ onCode, onClose, paused = false, lastRead = '', children = null }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const trackRef = useRef(null);
  const pausedRef = useRef(paused);
  const onCodeRef = useRef(onCode);
  const seenRef = useRef({ code: '', at: 0 });
  const photoRef = useRef(null);
  const [status, setStatus] = useState('Abrindo a câmera…');
  const [error, setError] = useState('');
  const [cams, setCams] = useState([]);
  const [camId, setCamId] = useState('');
  const [zoom, setZoom] = useState(null); // { min, max, step, value }
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torch, setTorch] = useState(false);
  const [hit, setHit] = useState(false);

  pausedRef.current = paused;
  onCodeRef.current = onCode;

  const emit = (raw) => {
    const code = String(raw || '').replace(/\s+/g, '').trim();
    if (!code) return false;
    const now = Date.now();
    const seen = seenRef.current;
    // mesmo código ainda na frente da câmera: não conta de novo
    if (code === seen.code && now - seen.at < 1300) { seen.at = now; return true; }
    seenRef.current = { code, at: now };
    setHit(true);
    setTimeout(() => setHit(false), 350);
    try { navigator.vibrate && navigator.vibrate(60); } catch (_) { /* opcional */ }
    onCodeRef.current?.(code);
    return true;
  };

  const startCam = async (devId) => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    const v = { width: { ideal: 1920 }, height: { ideal: 1080 }, advanced: [{ focusMode: 'continuous' }] };
    if (devId) v.deviceId = { exact: devId };
    else v.facingMode = { ideal: 'environment' };
    const stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false });
    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    trackRef.current = track;
    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      await video.play().catch(() => {});
    }
    const cap = track.getCapabilities ? track.getCapabilities() : {};
    try { if (cap.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (_) { /* opcional */ }
    setTorchAvailable(Boolean(cap.torch));
    setTorch(false);
    if (cap.zoom && cap.zoom.max > cap.zoom.min) {
      const max = Math.min(cap.zoom.max, 5);
      const value = Math.min(max, Math.max(cap.zoom.min, 1.5));
      setZoom({ min: cap.zoom.min, max, step: cap.zoom.step || 0.1, value });
      try { await track.applyConstraints({ advanced: [{ zoom: value }] }); } catch (_) { /* opcional */ }
    } else setZoom(null);
    const id = track.getSettings ? track.getSettings().deviceId || '' : '';
    setCamId(id);
    return id;
  };

  useEffect(() => {
    let alive = true;
    let timer = null;
    // trava a rolagem da página por trás da câmera
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // tira o foco do campo de texto (no celular ele abria o teclado por cima da câmera)
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('nocam'), { name: 'NoCamera' });
        const saved = readSaved();
        let cur;
        try { cur = await startCam(saved || undefined); } catch (e) { if (!saved) throw e; cur = await startCam(); }
        if (!alive) return;
        let list = [];
        try { list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch (_) { /* opcional */ }
        if (!alive) return;
        setCams(list);
        if (!saved && list.length > 1) {
          const b = pickBack(list);
          if (b?.deviceId && b.deviceId !== cur) { try { cur = await startCam(b.deviceId); } catch (_) { /* fica na atual */ } }
        }
        const { native, decode } = await makeDecoder();
        if (!alive) return;
        setStatus(`${native ? 'Leitor nativo do celular ativo. ' : ''}Encaixe o código na faixa. Se não focar, afaste um pouco, use o zoom ou toque no vídeo.`);
        const video = videoRef.current;
        const loop = async () => {
          if (!alive) return;
          if (!pausedRef.current && video && video.readyState >= 2 && video.videoWidth) {
            try { emit(await decode(video)); } catch (_) { /* quadro ruim */ }
          }
          timer = setTimeout(loop, native ? 90 : 140);
        };
        loop();
      } catch (e) {
        if (!alive) return;
        setError(
          e?.name === 'NotAllowedError'
            ? 'A câmera foi bloqueada. Toque no cadeado ao lado do endereço e permita a câmera.'
            : !window.isSecureContext
              ? 'A câmera só funciona em HTTPS (ou localhost).'
              : 'A câmera ao vivo não abriu aqui. Use "Tirar foto".'
        );
      }
    })();

    return () => {
      alive = false;
      clearTimeout(timer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      trackRef.current = null;
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Esc fecha
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const changeCam = async (id) => {
    save(id);
    setError('');
    try { await startCam(id); } catch (_) { setStatus('Essa câmera não abriu. Escolha outra.'); }
  };

  const changeZoom = (value) => {
    setZoom((z) => (z ? { ...z, value } : z));
    trackRef.current?.applyConstraints({ advanced: [{ zoom: value }] }).catch(() => {});
  };

  const tapFocus = async () => {
    const track = trackRef.current;
    if (!track?.getCapabilities) return;
    try {
      const c = track.getCapabilities();
      if (c.focusMode?.includes('single-shot')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
        setTimeout(() => trackRef.current?.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}), 800);
      }
    } catch (_) { /* opcional */ }
  };

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torch }] }); setTorch(!torch); } catch (_) { setTorch(false); }
  };

  const readPhoto = async (file) => {
    if (!file) return;
    setStatus('Lendo a foto…');
    try {
      let code = '';
      const det = await getDetector();
      if (det) {
        const bmp = await createImageBitmap(file);
        const r = await det.detect(bmp);
        if (r.length) code = r[0].rawValue;
      }
      if (!code) {
        const Z = await loadZxing();
        const reader = new Z.BrowserMultiFormatReader();
        const url = URL.createObjectURL(file);
        try { code = (await reader.decodeFromImageUrl(url)).getText(); } finally { URL.revokeObjectURL(url); }
      }
      seenRef.current = { code: '', at: 0 };
      if (!emit(code)) throw new Error('vazio');
      setStatus('Foto lida.');
    } catch (_) {
      setStatus('Não achei código nessa foto. Tente mais perto, com boa luz e o código reto.');
    }
  };

  const btn = 'px-3 py-2 rounded-lg border border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-slate-800';

  return (
    <div className="fixed inset-0 z-50 bg-black/95 text-slate-100 flex flex-col" role="dialog" aria-modal="true" aria-label="Câmera do leitor">
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900">
        <span className="flex items-center gap-1.5 text-sm font-semibold"><Camera className="w-4 h-4 text-amber-400" /> Câmera</span>
        <button type="button" onClick={onClose} aria-label="Fechar câmera" className="p-2 rounded-lg hover:bg-slate-800 cursor-pointer">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-xl p-3 space-y-3">
          {error ? (
            <p className="rounded-lg bg-slate-900 p-4 text-sm text-rose-300">{error}</p>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-black">
              <video ref={videoRef} playsInline muted autoPlay onClick={tapFocus} className="w-full aspect-[4/3] object-cover block" />
              <div
                className={`pointer-events-none absolute left-[8%] right-[8%] top-[32%] bottom-[32%] rounded-lg border-[3px] transition-colors shadow-[0_0_0_999px_rgba(0,0,0,0.4)] ${
                  hit ? 'border-emerald-400' : paused ? 'border-amber-400/60' : 'border-amber-400'
                }`}
              >
                <div className="absolute left-[4%] right-[4%] top-1/2 h-0.5 bg-red-500/60" />
              </div>
            </div>
          )}

          <p className="text-lg font-bold break-words min-h-[1.5em]" aria-live="polite">
            {paused ? 'Pausado: resolva o código abaixo.' : lastRead || 'Aponte para o código de barras'}
          </p>
          {!error && <p className="text-xs text-slate-400">{status}</p>}

          {children}

          <div className="flex flex-wrap items-center gap-2">
            {cams.length > 1 && (
              <select
                value={camId}
                onChange={(e) => changeCam(e.target.value)}
                aria-label="Escolher câmera"
                className="flex-1 min-w-[180px] rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-xs"
              >
                {cams.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Câmera ${i + 1}`}</option>)}
              </select>
            )}
            {zoom && (
              <label className="flex flex-1 min-w-[160px] items-center gap-2 text-xs font-semibold">
                Zoom
                <input type="range" min={zoom.min} max={zoom.max} step={zoom.step} value={zoom.value} onChange={(e) => changeZoom(Number(e.target.value))} className="flex-1 accent-amber-500" />
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {torchAvailable && (
              <button type="button" onClick={toggleTorch} className={btn}>
                <Flashlight className="w-4 h-4" /> {torch ? 'Apagar lanterna' : 'Lanterna'}
              </button>
            )}
            <button type="button" onClick={() => photoRef.current?.click()} className={btn}>
              <ImageUp className="w-4 h-4" /> Tirar foto
            </button>
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; readPhoto(f); }}
            />
            <button type="button" onClick={onClose} className={`${btn} ml-auto`}>Fechar</button>
          </div>
        </div>
      </div>
    </div>
  );
}
