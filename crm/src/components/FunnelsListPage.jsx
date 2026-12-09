import React, { useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { Layers, Plus, Edit2, Users, DollarSign, Archive, RotateCcw } from 'lucide-react';

export default function FunnelsListPage({
  funnels = [],
  leads = [],
  onSelectFunnel,
  onOpenNewFunnelModal,
  onOpenEditFunnelModal,
}) {
  const { isDark } = useTheme();
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [tab, setTab] = useState('active'); // 'active' | 'archived'
  const [restoreFunnel, setRestoreFunnel] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const activeFunnels = funnels.filter((f) => !f.is_archived);
  const archivedFunnels = funnels.filter((f) => Boolean(f.is_archived));
  const displayed = tab === 'active' ? activeFunnels : archivedFunnels;

  const handleArchive = async (e, funnel) => {
    e.stopPropagation();
    setBusyId(funnel.id);
    try {
      await fetch(`${API_BASE_URL}/crm/funnels/${encodeURIComponent(funnel.id)}/archive`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      window.location.reload();
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (mode) => {
    if (!restoreFunnel) return;
    setBusyId(restoreFunnel.id);
    try {
      await fetch(`${API_BASE_URL}/crm/funnels/${encodeURIComponent(restoreFunnel.id)}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ mode }),
      });
      setRestoreFunnel(null);
      window.location.reload();
    } finally {
      setBusyId(null);
    }
  };

  const cardBg = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl mx-auto w-full select-none space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Layers className="w-5 h-5 text-amber-500" />
            Funis de vendas
          </h1>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Acesse os funis ativos, arquive campanhas encerradas ou restaure históricos sem perder dados.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className={`inline-flex p-1 rounded-xl border ${cardBg}`}>
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === 'active' ? 'bg-amber-500 text-slate-950' : muted
              }`}
            >
              Ativos ({activeFunnels.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('archived')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === 'archived' ? 'bg-amber-500 text-slate-950' : muted
              }`}
            >
              Arquivados ({archivedFunnels.length})
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenNewFunnelModal}
            className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Novo funil
          </button>
        </div>
      </div>

      {displayed.length === 0 ? (
        <div className={`p-10 rounded-xl border text-center text-xs ${cardBg} ${muted}`}>
          {tab === 'active' ? 'Nenhum funil ativo encontrado.' : 'Nenhum funil arquivado.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {displayed.map((funnel) => {
            const funnelLeads = leads.filter((l) => l.funnel_id === funnel.id);
            const funnelValue = funnelLeads.reduce((acc, l) => acc + (parseFloat(l.estimated_value) || 0), 0);
            const stageCount = (funnel.stages || []).length;

            return (
              <div
                key={funnel.id}
                onClick={() => !funnel.is_archived && onSelectFunnel(funnel.id)}
                className={`p-4 rounded-xl border transition flex flex-col justify-between gap-3 ${cardBg} ${
                  funnel.is_archived ? 'opacity-80' : 'hover:border-amber-500/50 cursor-pointer'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: funnel.color || '#f59e0b' }} />
                      <h2 className="text-sm font-semibold truncate">{funnel.name}</h2>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!funnel.is_archived && onOpenEditFunnelModal && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onOpenEditFunnelModal(funnel); }}
                          className="p-1 rounded-lg text-slate-400 hover:text-amber-400 cursor-pointer"
                          title="Editar funil"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!funnel.is_archived ? (
                        <button
                          type="button"
                          disabled={busyId === funnel.id}
                          onClick={(e) => handleArchive(e, funnel)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Arquivar funil"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === funnel.id}
                          onClick={(e) => { e.stopPropagation(); setRestoreFunnel(funnel); }}
                          className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Restaurar
                        </button>
                      )}
                    </div>
                  </div>
                  {funnel.description && (
                    <p className={`text-xs line-clamp-2 ${muted}`}>{funnel.description}</p>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-800/60 tabular-nums">
                  <span className={`flex items-center gap-1 ${muted}`}>
                    <Users className="w-3.5 h-3.5" /> {funnelLeads.length} leads ({stageCount} etapas)
                  </span>
                  <span className="font-semibold text-emerald-400 flex items-center gap-0.5">
                    <DollarSign className="w-3.5 h-3.5" />
                    {funnelValue.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Restaurar Funil Arquivado (3 modos — nunca apaga dados reais) */}
      {restoreFunnel && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setRestoreFunnel(null)}>
          <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-md p-5 rounded-2xl border space-y-4 ${cardBg}`}>
            <div>
              <h2 className="text-base font-semibold">Restaurar funil: {restoreFunnel.name}</h2>
              <p className={`text-xs mt-1 ${muted}`}>
                Escolha como deseja reativar este funil. Nenhum dado histórico é apagado permanentemente.
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => handleRestore('keep')}
                className={`w-full p-3 rounded-xl border text-left hover:border-amber-500/50 cursor-pointer ${cardBg}`}
              >
                <p className="text-xs font-semibold">Restaurar no estado em que está</p>
                <p className={`text-[11px] ${muted}`}>Reativa o funil mantendo todos os leads nas mesmas etapas.</p>
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => handleRestore('reset_stage')}
                className={`w-full p-3 rounded-xl border text-left hover:border-amber-500/50 cursor-pointer ${cardBg}`}
              >
                <p className="text-xs font-semibold">Mover todos os leads para Contato Inicial</p>
                <p className={`text-[11px] ${muted}`}>Reativa o funil e coloca todos os leads na 1ª coluna.</p>
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => handleRestore('clone_clean')}
                className={`w-full p-3 rounded-xl border text-left hover:border-amber-500/50 cursor-pointer ${cardBg}`}
              >
                <p className="text-xs font-semibold text-amber-400">Começar do zero (criar cópia limpa)</p>
                <p className={`text-[11px] ${muted}`}>Cria uma cópia ativa sem leads e mantém este funil arquivado como histórico.</p>
              </button>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setRestoreFunnel(null)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${cardBg} cursor-pointer`}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
