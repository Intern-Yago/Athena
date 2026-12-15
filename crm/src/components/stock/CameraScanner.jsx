import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, Flashlight } from 'lucide-react';

// Mesma leitura do bipper (~/Documentos/bipper): BarcodeDetector nativo quando existe (Android/Chrome)
// e, se não, ZXing carregado sob demanda, lendo só a faixa central do vídeo.
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code'];
const ZXING_URL = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';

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

async function makeDecoder() {
  if ('BarcodeDetector' in window) {
    try {
      const sup = await window.BarcodeDetector.getSupportedFormats();
      const f = FORMATS.filter((x) => sup.includes(x));
      if (f.length) {
        const det = new window.BarcodeDetector({ formats: f });
        return async (video) => {
          const r = await det.detect(video);
          return r && r.length ? r[0].rawValue : null;
        };
      }
    } catch (_) { /* cai no ZXing */ }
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
  return async (video) => {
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
  };
}

export default function CameraScanner({ onCode, onClose, paused = false, lastRead = '' }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const pausedRef = useRef(paused);
  const onCodeRef = useRef(onCode);
  const [error, setError] = useState('');
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torch, setTorch] = useState(false);
  const [hit, setHit] = useState(false);

  pausedRef.current = paused;
  onCodeRef.current = onCode;

  useEffect(() => {
    let alive = true;
    let timer = null;
    let seen = { code: '', at: 0 };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocam');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play().catch(() => {});
        const track = stream.getVideoTracks()[0];
        const cap = track.getCapabilities ? track.getCapabilities() : {};
        setTorchAvailable(Boolean(cap.torch));
        try { if (cap.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (_) { /* opcional */ }
        const decode = await makeDecoder();
        const loop = async () => {
          if (!alive) return;
          if (!pausedRef.current && video.readyState >= 2 && video.videoWidth) {
            try {
              const raw = await decode(video);
              const code = String(raw || '').replace(/\s+/g, '').trim();
              if (code) {
                const now = Date.now();
                // mesmo código ainda na frente da câmera: não conta de novo
                if (code === seen.code && now - seen.at < 1300) seen.at = now;
                else {
                  seen = { code, at: now };
                  setHit(true);
                  setTimeout(() => alive && setHit(false), 350);
                  onCodeRef.current?.(code);
                }
              }
            } catch (_) { /* quadro ruim */ }
          }
          timer = setTimeout(loop, 110);
        };
        loop();
      } catch (e) {
        setError(
          window.isSecureContext
            ? 'Não foi possível abrir a câmera. Confira a permissão do navegador.'
            : 'A câmera só funciona em HTTPS (ou localhost).'
        );
      }
    })();
    return () => {
      alive = false;
      clearTimeout(timer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torch }] }); setTorch(!torch); } catch (_) { setTorch(false); }
  };

  return (
    <div className="rounded-xl border border-slate-700 bg-black overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900 text-slate-200 text-xs">
        <span className="flex items-center gap-1.5 font-semibold"><Camera className="w-3.5 h-3.5 text-amber-400" /> Câmera</span>
        <div className="flex items-center gap-2">
          {torchAvailable && (
            <button type="button" onClick={toggleTorch} className="px-2 py-1 rounded-lg border border-slate-700 flex items-center gap-1 cursor-pointer">
              <Flashlight className="w-3.5 h-3.5" /> {torch ? 'Apagar' : 'Lanterna'}
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Fechar câmera" className="p-1 rounded-lg hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      {error ? (
        <p className="p-4 text-xs text-rose-300">{error}</p>
      ) : (
        <div className="relative">
          <video ref={videoRef} playsInline muted className="w-full max-h-[50vh] object-cover" />
          <div
            className={`pointer-events-none absolute left-[8%] right-[8%] top-[30%] bottom-[30%] rounded-lg border-2 transition-colors ${
              hit ? 'border-emerald-400 bg-emerald-400/10' : paused ? 'border-amber-400/60' : 'border-white/70'
            }`}
          />
          <p className="absolute bottom-2 left-0 right-0 text-center text-[11px] text-white/90 drop-shadow">
            {paused ? 'Pausado: resolva o código acima.' : lastRead || 'Aponte o código de barras para a faixa.'}
          </p>
        </div>
      )}
    </div>
  );
}
