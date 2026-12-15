import React from 'react';
import { X } from 'lucide-react';

/** Modal padrão do estoque: fundo fixo (fecha clicando fora/Esc pelo backdropDismiss) e botão X com data-modal-close. */
export default function ModalShell({ title, isDark, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-xs flex items-start sm:items-center justify-center p-4">
      <div className={`w-full ${wide ? 'max-w-4xl' : 'max-w-2xl'} rounded-2xl border shadow-xl my-auto ${isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'}`}>
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <h2 className="text-sm font-semibold">{title}</h2>
          <button type="button" data-modal-close onClick={onClose} aria-label="Fechar" className={`p-1.5 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 max-h-[78vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
