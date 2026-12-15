import React, { useEffect, useRef, useState } from 'react';
import { X, ScanLine, Camera, Keyboard } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { extractVoucherCode } from './voucherUtils';

const hasDetector = () => typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function';

/**
 * Ler o QR do voucher pela câmera (BarcodeDetector, Chrome/Android) ou digitar o código.
 * No iPhone, a câmera do próprio aparelho já abre o link do QR; aqui fica o campo para digitar.
 */
export default function QrScannerModal({ isOpen, onClose, onCode }) {
  const { isDark } = useTheme();
  const videoRef = useRef(null);
  const [typed, setTyped] = useState('');
  const [camError, setCamError] = useState('');
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    setTyped('');
    setCamError('');
    if (!hasDetector() || !navigator.mediaDevices?.getUserMedia) {
      setCamError('Este navegador não lê QR pela câmera. Digite o código abaixo (ou use a câmera do celular, que abre o link direto).');
      return undefined;
    }
    let stream = null;
    let stopped = false;
    let timer = null;
    (async () => {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped) return;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        setScanning(true);
        const tick = async () => {
          if (stopped) return;
          try {
            const found = await detector.detect(video);
            const value = found?.[0]?.rawValue;
            if (value) { stopped = true; onCode(extractVoucherCode(value)); return; }
          } catch (_) { /* quadro ainda não pronto */ }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch (err) {
        setCamError(err?.name === 'NotAllowedError'
          ? 'Sem permissão para a câmera. Libere a câmera para este site ou digite o código.'
          : 'Não foi possível abrir a câmera. Digite o código abaixo.');
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      setScanning(false);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <div className={`w-full max-w-md my-4 rounded-2xl border shadow-2xl ${isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'}`}>
        <div className={`flex items-center justify-between px-5 py-4 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <h2 className="text-base font-bold flex items-center gap-2"><ScanLine className="w-5 h-5 text-amber-500" /> Ler QR do voucher</h2>
          <button type="button" data-modal-close aria-label="Fechar" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800/60 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          {!camError ? (
            <div className="relative rounded-xl overflow-hidden bg-black aspect-square">
              <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
              <div className="absolute inset-8 border-2 border-amber-400/80 rounded-2xl pointer-events-none" />
              <p className="absolute bottom-2 inset-x-0 text-center text-xs text-white/80 flex items-center justify-center gap-1">
                <Camera className="w-3.5 h-3.5" /> {scanning ? 'Aponte para o QR do voucher' : 'Abrindo a câmera...'}
              </p>
            </div>
          ) : (
            <p className={`text-sm ${muted}`}>{camError}</p>
          )}
          <form
            onSubmit={(e) => { e.preventDefault(); const c = extractVoucherCode(typed); if (c) onCode(c); }}
            className="space-y-2"
          >
            <label htmlFor="vch-typed" className="text-xs font-semibold flex items-center gap-1.5"><Keyboard className="w-3.5 h-3.5" /> Ou digite o código</label>
            <div className="flex gap-2">
              <input
                id="vch-typed" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="ATH-XXXX-XX" autoCapitalize="characters"
                className={`flex-1 px-3 py-2 rounded-xl text-sm font-mono uppercase border outline-none focus:border-amber-500 ${isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300'}`}
              />
              <button type="submit" className="px-4 py-2 rounded-xl text-sm font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer">Abrir</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
