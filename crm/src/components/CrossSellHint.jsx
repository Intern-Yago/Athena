import React, { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

/**
 * Venda cruzada pelo parque de equipamentos (Plano Diretor, seção 03) dentro da tarefa.
 * Só sugere: a Nathalia confirma a necessidade com o cliente antes de ofertar.
 */
export default function CrossSellHint({ customerId, isDark, onRegister }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!customerId) { setData(null); return undefined; }
    let alive = true;
    fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(customerId)}/cross-sell`, { headers: getAuthHeaders() })
      .then((r) => r.json())
      .then((j) => { if (alive) setData(j.success ? j.data : null); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [customerId, API_BASE_URL, getAuthHeaders]);

  if (!data || (!data.blocked && !(data.suggestions || []).length && !data.evoluiu)) return null;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className={`pt-3 border-t space-y-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
        <Layers className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" /> Venda cruzada pelo parque
      </p>
      {data.blocked ? (
        <p className="text-xs text-rose-400">{data.blocked}</p>
      ) : (
        <>
          {data.suggestions.map((s) => (
            <div key={s.base} className="text-xs space-y-1.5">
              <p className={muted}>
                Tem <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>{s.base}</strong>
                {s.evidence === 'comprou' ? ' (comprou conosco)' : ' (parque cadastrado)'}. Pode precisar de:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {s.ofertas.map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => onRegister?.(o)}
                    title="Registrar a necessidade e enviar para o comercial"
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-amber-500/30 text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                  >
                    + {o}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {data.evoluiu && (
            <div className="text-xs space-y-1.5">
              <p className={muted}><strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>Athena Evoluiu:</strong> {data.evoluiu.motivo}</p>
              <button
                type="button"
                onClick={() => onRegister?.(data.evoluiu.oferta)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-amber-500/30 text-amber-400 hover:bg-amber-500/10 cursor-pointer"
              >
                + {data.evoluiu.oferta}
              </button>
            </div>
          )}
          <p className={`text-[11px] ${muted}`}>Confirme a necessidade com o cliente antes de ofertar.</p>
        </>
      )}
    </div>
  );
}
