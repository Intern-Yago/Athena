import React, { useState, useEffect } from 'react';
import { X, MessageSquare, ExternalLink, ShoppingBag, MapPin, Phone, Building2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { purchasedSummary } from './PurchasedItems';

const BRL = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function CustomerSlideOver({ customer, onClose, onOpenFullProfile, onCustomerUpdated }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [summary, setSummary] = useState(null);
  const [talks, setTalks] = useState([]);
  const [crossSell, setCrossSell] = useState([]);
  const [origin, setOrigin] = useState(customer?.acquisition_origin || 'em_analise');
  const [savingOrigin, setSavingOrigin] = useState(false);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [newOrderForm, setNewOrderForm] = useState({ origin: 'representacao', supplier: 'EAATA', net_amount: '', commission_amount: '', product_name: '', needs_installation: false, order_date: new Date().toISOString().slice(0, 10) });
  const [savingOrder, setSavingOrder] = useState(false);

  useEffect(() => {
    if (!customer?.id) return;
    setOrigin(customer.acquisition_origin || 'em_analise');
    setSummary(null);
    setTalks([]);
    setCrossSell([]);
    fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(customer.id)}/orders`, {
      headers: getAuthHeaders(),
    })
      .then((r) => r.json())
      .then((j) => {
        if (j.success && j.data) setSummary(j.data);
      })
      .catch(() => {});
    fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(customer.id)}/talks`, {
      headers: getAuthHeaders(),
    })
      .then((r) => r.json())
      .then((j) => {
        if (j.success && Array.isArray(j.data)) setTalks(j.data);
      })
      .catch(() => {});
    fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(customer.id)}/cross-sell`, {
      headers: getAuthHeaders(),
    })
      .then((r) => r.json())
      .then((j) => {
        if (!j.success || !j.data) return;
        // Venda cruzada pelo parque (regras do Plano Diretor, editáveis em Central → Configurações)
        if (j.data.blocked) { setCrossSell([{ product: 'Sem ofertas por enquanto', reason: j.data.blocked }]); return; }
        const list = [];
        for (const sg of j.data.suggestions || []) {
          for (const o of sg.ofertas) {
            list.push({ product: o, reason: `Tem ${sg.base} (${sg.evidence === 'comprou' ? 'comprou conosco' : 'parque cadastrado'}). Confirmar a necessidade antes de ofertar.` });
          }
        }
        if (j.data.evoluiu) list.push({ product: j.data.evoluiu.oferta, reason: `Athena Evoluiu: ${j.data.evoluiu.motivo}` });
        setCrossSell(list);
      })
      .catch(() => {});
  }, [customer, API_BASE_URL, getAuthHeaders]);

  if (!customer) return null;

  const handleOriginChange = async (nextOrigin) => {
    setOrigin(nextOrigin);
    setSavingOrigin(true);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(customer.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ acquisition_origin: nextOrigin, acquisition_origin_source: 'manual' }),
      });
      const j = await res.json();
      if (j.success && onCustomerUpdated) onCustomerUpdated(j.data || { ...customer, acquisition_origin: nextOrigin });
    } catch (_) {
    } finally {
      setSavingOrigin(false);
    }
  };

  const openWhatsApp = () => {
    const digits = String(customer.phone || '').replace(/\D/g, '');
    if (!digits) return;
    const full = digits.startsWith('55') ? digits : `55${digits}`;
    window.open(`https://wa.me/${full}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xl h-full flex flex-col border-l shadow-2xl ${
          isDark ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {customer.abc_class && (
                <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                  customer.abc_class === 'A' ? 'bg-amber-500/20 text-amber-400'
                    : customer.abc_class === 'B' ? 'bg-sky-500/20 text-sky-400'
                    : 'bg-slate-500/20 text-slate-400'
                }`}>
                  Curva {customer.abc_class}
                </span>
              )}
              {customer.rfv_code && (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-400">
                  RFV {customer.rfv_code}
                </span>
              )}
              {customer.priority_band && (
                <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                  customer.priority_band === 'P0' ? 'bg-rose-500/20 text-rose-400'
                    : customer.priority_band === 'P1' ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-emerald-500/15 text-emerald-400'
                }`}>
                  {customer.priority_band}
                </span>
              )}
            </div>
            <h2 className="text-base font-black mt-1.5 truncate">{customer.name}</h2>
            {customer.fantasy_name && customer.fantasy_name !== customer.name && (
              <p className="text-xs text-amber-500 font-bold flex items-center gap-1 truncate">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                {customer.fantasy_name}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {customer.phone && (
              <button
                type="button"
                onClick={openWhatsApp}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 flex items-center gap-1.5 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" /> WhatsApp
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenFullProfile(customer)}
              className="px-3.5 py-2 rounded-xl text-xs font-black bg-amber-500 text-slate-950 hover:bg-amber-400 flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" /> Abrir Ficha Completa
            </button>
            <button
              type="button"
              onClick={() => setNewOrderOpen((v) => !v)}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-amber-500/40 text-amber-400 hover:bg-amber-500/10 cursor-pointer"
            >
              + Registrar pedido
            </button>
          </div>

          {newOrderOpen && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingOrder(true);
                try {
                  const res = await fetch(`${API_BASE_URL}/crm/orders/manual`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                    body: JSON.stringify({
                      customer_id: customer.id,
                      ...newOrderForm,
                      net_amount: Number(newOrderForm.net_amount),
                      commission_amount: newOrderForm.commission_amount ? Number(newOrderForm.commission_amount) : null,
                    }),
                  });
                  const j = await res.json();
                  if (j.success) {
                    setNewOrderOpen(false);
                    setNewOrderForm({ origin: 'representacao', supplier: 'EAATA', net_amount: '', commission_amount: '', product_name: '', needs_installation: false, order_date: new Date().toISOString().slice(0, 10) });
                    fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(customer.id)}/orders`, { headers: getAuthHeaders() })
                      .then((r) => r.json())
                      .then((d) => { if (d.success && d.data) setSummary(d.data); });
                  }
                } finally {
                  setSavingOrder(false);
                }
              }}
              className={`p-3.5 rounded-xl border space-y-2.5 text-xs ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
            >
              <p className="font-semibold">Registrar venda (Representação / Distribuição)</p>
              <div className="grid grid-cols-2 gap-2">
                <select value={newOrderForm.supplier} onChange={(e) => setNewOrderForm({ ...newOrderForm, supplier: e.target.value, origin: e.target.value === 'Athena' ? 'distribuicao' : 'representacao' })} className={`px-2.5 py-1.5 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`}>
                  <option value="EAATA">EAATA (Rep.)</option>
                  <option value="MAHOVI">MAHOVI (Rep.)</option>
                  <option value="Athena">Athena (Dist.)</option>
                </select>
                <input type="date" value={newOrderForm.order_date} onChange={(e) => setNewOrderForm({ ...newOrderForm, order_date: e.target.value })} className={`px-2.5 py-1.5 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`} />
              </div>
              <input required placeholder="Produto / Equipamento" value={newOrderForm.product_name} onChange={(e) => setNewOrderForm({ ...newOrderForm, product_name: e.target.value })} className={`w-full px-2.5 py-1.5 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`} />
              <div className="grid grid-cols-2 gap-2">
                <input required type="number" step="0.01" placeholder="Valor líquido (R$)" value={newOrderForm.net_amount} onChange={(e) => setNewOrderForm({ ...newOrderForm, net_amount: e.target.value })} className={`px-2.5 py-1.5 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`} />
                <input type="number" step="0.01" placeholder="Comissão (R$, opcional)" value={newOrderForm.commission_amount} onChange={(e) => setNewOrderForm({ ...newOrderForm, commission_amount: e.target.value })} className={`px-2.5 py-1.5 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`} />
              </div>
              <label className="flex items-start gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(newOrderForm.needs_installation)}
                  onChange={(e) => setNewOrderForm({ ...newOrderForm, needs_installation: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 accent-amber-500"
                />
                <span className="text-[11px] leading-snug">
                  <strong>Aguardando instalação / montagem</strong> (abre chamado automático p/ Setor Assistência &amp; Montagem — Henrique)
                </span>
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setNewOrderOpen(false)} className="px-2.5 py-1 rounded-lg text-slate-400 cursor-pointer">Cancelar</button>
                <button type="submit" disabled={savingOrder} className="px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer disabled:opacity-50">
                  {savingOrder ? 'Salvando...' : 'Salvar pedido'}
                </button>
              </div>
            </form>
          )}

          {/* Contact info */}
          <div className={`p-4 rounded-2xl border space-y-2 text-xs ${isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-semibold">{customer.phone || 'Sem telefone'}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>{[customer.city, customer.state].filter(Boolean).join(' / ') || 'Localização não informada'}</span>
            </div>
            {(customer.cnpj || customer.cpf) && (
              <p className="text-[11px] text-slate-400">Doc.: {customer.cnpj || customer.cpf}</p>
            )}
          </div>

          {/* 1-click Origin */}
          <div className={`pt-4 border-t space-y-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-400">Origem de aquisição</label>
              {savingOrigin && <span className="text-xs text-amber-400 font-medium">Salvando...</span>}
            </div>
            <select
              value={origin}
              onChange={(e) => handleOriginChange(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none cursor-pointer ${
                origin === 'em_analise'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-400'
                  : isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              <option value="em_analise">Em análise (perguntar ao cliente)</option>
              <option value="google_ads">Google Ads</option>
              <option value="site_organico">Site / Google Orgânico</option>
              <option value="meta_ads">Meta Ads (Insta/Face)</option>
              <option value="instagram_organico">Instagram Orgânico</option>
              <option value="whatsapp_status">Status do WhatsApp</option>
              <option value="indicacao">Indicação</option>
              <option value="equipe_externa">Equipe Externa / Prospecção</option>
              <option value="base_historica">Base Histórica</option>
            </select>
            {customer.acquisition_origin_detail && (
              <p className="text-[11px] text-slate-400">{customer.acquisition_origin_detail}</p>
            )}
          </div>

          {/* Orders Summary (sem card-dentro-de-card) */}
          <div className={`pt-4 border-t space-y-3 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <h3 className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-amber-500" /> Histórico de compras
            </h3>
            {summary ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <p className="text-xs text-slate-500">Total gasto</p>
                    <p className="text-sm font-semibold tabular-nums text-emerald-400">{BRL(summary.summary?.totalSpent ?? summary.totalSpent)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Pedidos</p>
                    <p className="text-sm font-semibold tabular-nums">{summary.summary?.totalOrders ?? summary.totalOrders ?? (summary.orders?.length || 0)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Recência</p>
                    <p className="text-sm font-semibold tabular-nums">
                      {customer.rfv_r_days != null ? `${customer.rfv_r_days}d` : '—'}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  1ª compra: {summary.firstOrderDate ? String(summary.firstOrderDate).slice(0, 10) : '—'} · Última: {summary.lastOrderDate ? String(summary.lastOrderDate).slice(0, 10) : '—'}
                </p>
                {Array.isArray(summary.orders) && summary.orders.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {summary.orders.slice(0, 5).map((o) => (
                      <div key={o.id} className={`px-3 py-2 rounded-xl border flex items-center justify-between text-xs ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200'}`}>
                        <div className="min-w-0">
                          <p className="font-bold truncate">{o.supplier || o.origin}</p>
                          <p className="text-[10px] text-slate-400">{String(o.order_date || '').slice(0, 10)}</p>
                          {purchasedSummary(o.items) && (
                            <p className="text-[10px] text-amber-500 font-semibold truncate" title={(o.items || []).map((i) => i.product_name).join(', ')}>
                              {purchasedSummary(o.items, 3)}
                            </p>
                          )}
                        </div>
                        <span className="font-black tabular-nums text-emerald-400 shrink-0">{BRL(o.net_amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-400">Carregando histórico...</p>
            )}
          </div>
          {/* Sugestões de Venda Cruzada pelo Parque de Equipamentos */}
          {crossSell.length > 0 && (
            <div className={`pt-4 border-t space-y-2.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
              <h3 className="text-xs font-semibold text-amber-400">Sugestões de venda cruzada</h3>
              <div className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}>
                {crossSell.map((cs, idx) => (
                  <div key={idx} className="py-2 text-xs">
                    <p className="font-semibold">{cs.product}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{cs.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Conversas Kommo + Análise IA (Nota 0-10) */}
          <div className={`p-4 rounded-2xl border space-y-3 ${isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            <h3 className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-amber-500" /> Conversas e avaliação IA ({talks.length})
            </h3>
            {talks.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhuma conversa analisada vinculada a este cliente ainda.</p>
            ) : (
              <div className="space-y-2">
                {talks.map((tk) => {
                  const a = tk.analysis || {};
                  const score = a.attendance_score != null ? Number(a.attendance_score) : null;
                  return (
                    <div key={tk.talk_id} className={`p-3 rounded-xl border space-y-1.5 text-xs ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">Talk #{tk.talk_id}</span>
                        <div className="flex items-center gap-2">
                          {score != null && (
                            <span className={`px-2 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                              score >= 8 ? 'bg-emerald-500/15 text-emerald-400'
                                : score >= 5 ? 'bg-amber-500/15 text-amber-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}>
                              Nota {score.toFixed(1)}/10
                            </span>
                          )}
                          {tk.lead_id && (
                            <a
                              href={`https://athenaconsultoria.kommo.com/leads/detail/${tk.lead_id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-semibold text-amber-400 hover:underline flex items-center gap-1"
                            >
                              Abrir no Kommo <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                      {a.crm_detailed_note && (
                        <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-3">{a.crm_detailed_note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
