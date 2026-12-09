import React from 'react';
import { crmApiFetch } from '../../utils/api';
import { useTheme } from '../../context/ThemeContext';

/** Chamada à API do CRM 2.0 (/api/crm/v2). Devolve `data` ou lança Error com a mensagem do servidor. */
export async function c2(path, { method = 'GET', body } = {}) {
  const res = await crmApiFetch(`/crm/v2${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = {};
  try { json = await res.json(); } catch (_) { /* resposta vazia */ }
  // Exige o envelope { success: true }: protege contra respostas de fallback (HTML do proxy, servidor reiniciando).
  if (!res.ok || json.success !== true) throw new Error(json.error || `Servidor do CRM indisponível (HTTP ${res.status}).`);
  return json.data;
}

export const qs = (o) => {
  const p = Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return p.length ? `?${p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}` : '';
};

export const brl = (v) => (v === null || v === undefined || v === '' ? '—'
  : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }));
export const brl2 = (v) => (v === null || v === undefined || v === '' ? '—'
  : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

/** Data civil (coluna DATE) ou instante; exibe dd/mm/aaaa no fuso de Brasília. */
export function fdate(v) {
  if (!v) return '—';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(s)) { const [y, m, d] = s.slice(0, 10).split('-'); return `${d}/${m}/${y}`; }
  return new Date(v).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}
export function fdatetime(v) {
  if (!v) return '—';
  return new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export const RESULT_LABELS = {
  respondeu: 'Respondeu', sem_resposta: 'Sem resposta', satisfeito: 'Satisfeito', pendencia: 'Pendência',
  necessidade: 'Necessidade mapeada', oportunidade: 'Oportunidade', sem_interesse: 'Sem interesse',
  recusou_contato: 'Pediu para não ser contatado', concluida_interna: 'Concluída (interna)',
};
export const ROLE_LABELS = { posvenda: 'Pós-vendas', comercial: 'Comercial' };
export const PRIORITY_LABELS = ['P0 · Pendência', 'P1 · Estratégico', 'P2 · Alto valor', 'P3 · Recompra', 'P4 · Base'];

export function useUi() {
  const { isDark } = useTheme();
  return {
    isDark,
    card: isDark ? 'bg-slate-900 border border-slate-800' : 'bg-white border border-slate-200',
    soft: isDark ? 'bg-slate-950 border border-slate-800' : 'bg-slate-50 border border-slate-200',
    muted: isDark ? 'text-slate-400' : 'text-slate-500',
    strong: isDark ? 'text-white' : 'text-slate-900',
    input: `w-full px-3 py-2 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-amber-500/50 ${
      isDark ? 'bg-slate-950 border border-slate-800 text-slate-100 placeholder:text-slate-600' : 'bg-white border border-slate-300 text-slate-900'}`,
    btn: 'px-3 py-2 rounded-xl text-xs font-black transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
    primary: 'bg-amber-500 text-slate-950 hover:bg-amber-400 shadow-md shadow-amber-500/20',
    ghost: isDark ? 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200',
    danger: 'bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30',
    row: isDark ? 'border-b border-slate-800 hover:bg-slate-800/50' : 'border-b border-slate-100 hover:bg-slate-50',
  };
}

const ABC_COLORS = { A: 'bg-amber-500 text-slate-950', B: 'bg-sky-500/20 text-sky-300 border border-sky-500/40', C: 'bg-slate-500/20 text-slate-400 border border-slate-500/40' };
export function AbcBadge({ abc }) {
  if (!abc) return <span className="text-[10px] text-slate-500">sem compra</span>;
  return <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-[11px] font-black ${ABC_COLORS[abc] || ABC_COLORS.C}`}>{abc}</span>;
}
export function PriorityBadge({ p }) {
  if (p === null || p === undefined) return null;
  const n = Number(p);
  const cls = n === 0 ? 'bg-red-500/20 text-red-300 border-red-500/40' : n === 1 ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
    : n === 2 ? 'bg-orange-500/15 text-orange-300 border-orange-500/30' : 'bg-slate-500/15 text-slate-400 border-slate-500/30';
  return <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-black ${cls}`}>P{n}</span>;
}

export function Stat({ label, value, hint, tone = 'default', onClick, active }) {
  const ui = useUi();
  const tones = { default: ui.strong, danger: 'text-red-400', amber: 'text-amber-400', green: 'text-emerald-400', sky: 'text-sky-400' };
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={`text-left p-3.5 rounded-2xl transition ${ui.card} ${onClick ? 'cursor-pointer hover:border-amber-500/50' : 'cursor-default'} ${active ? 'ring-2 ring-amber-500' : ''}`}>
      <div className={`text-[10px] uppercase tracking-wider font-extrabold ${ui.muted}`}>{label}</div>
      <div className={`text-2xl font-black mt-1 ${tones[tone]}`}>{value}</div>
      {hint && <div className={`text-[10px] mt-0.5 ${ui.muted}`}>{hint}</div>}
    </button>
  );
}

export function Drawer({ title, subtitle, onClose, children, width = 'max-w-2xl' }) {
  const ui = useUi();
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className={`relative w-full ${width} h-full overflow-y-auto shadow-2xl ${ui.isDark ? 'bg-slate-900 border-l border-slate-800' : 'bg-white border-l border-slate-200'}`}>
        <div className={`sticky top-0 z-10 px-5 py-4 flex items-start justify-between gap-3 ${ui.isDark ? 'bg-slate-900/95 border-b border-slate-800' : 'bg-white/95 border-b border-slate-200'}`}>
          <div className="min-w-0">
            <div className={`font-black text-sm truncate ${ui.strong}`}>{title}</div>
            {subtitle && <div className={`text-[11px] mt-0.5 ${ui.muted}`}>{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className={`${ui.btn} ${ui.ghost}`}>Fechar</button>
        </div>
        <div className="p-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function Section({ title, right, children }) {
  const ui = useUi();
  return (
    <div className={`rounded-2xl p-4 ${ui.card}`}>
      <div className="flex items-center justify-between mb-3 gap-2">
        <div className={`text-[11px] uppercase tracking-wider font-extrabold ${ui.muted}`}>{title}</div>
        {right}
      </div>
      {children}
    </div>
  );
}

export function Empty({ children }) {
  const ui = useUi();
  return <div className={`text-xs py-6 text-center ${ui.muted}`}>{children}</div>;
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return <div className="px-3 py-2 rounded-xl text-xs font-bold bg-red-500/10 border border-red-500/40 text-red-300">{error}</div>;
}

export function waLink(phone, text) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return null;
  if (!d.startsWith('55')) d = `55${d}`;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
