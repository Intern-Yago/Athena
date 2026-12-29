import React from 'react';
import { Package } from 'lucide-react';

// Produtos de uma compra (crm_order_items). Aceita os dois formatos que a API devolve:
// { product_name, quantity, total_price } (compras do cliente) e { name, quantity, total } (tarefas e cards).
const norm = (it) => ({
  name: it?.product_name || it?.name || '',
  sku: it?.sku || '',
  qty: Number(it?.quantity || 1),
  total: it?.total_price ?? it?.total ?? null,
});

const qtyLabel = (q) => (Number.isInteger(q) ? q : q.toLocaleString('pt-BR'));
const BRL = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Uma linha: "2× Jogo de chaves, Testador de bateria +1". Para fila de tarefas e cards do funil. */
export function purchasedSummary(items, max = 2) {
  const list = (Array.isArray(items) ? items : []).map(norm).filter((i) => i.name);
  if (list.length === 0) return '';
  const head = list.slice(0, max).map((i) => `${i.qty > 1 ? `${qtyLabel(i.qty)}× ` : ''}${i.name}`).join(', ');
  return list.length > max ? `${head} +${list.length - max}` : head;
}

/** Lista completa, com quantidade, código e valor. */
export default function PurchasedItems({ items, isDark, showValues = true, emptyText = null, className = '' }) {
  const list = (Array.isArray(items) ? items : []).map(norm).filter((i) => i.name);
  if (list.length === 0) {
    return emptyText ? <p className={`text-[11px] italic text-slate-400 ${className}`}>{emptyText}</p> : null;
  }
  return (
    <ul className={`space-y-1 ${className}`}>
      {list.map((i, idx) => (
        <li key={`${i.sku}-${idx}`} className="flex items-start justify-between gap-2 text-[11px] leading-snug">
          <span className="flex items-start gap-1.5 min-w-0">
            <Package className="w-3 h-3 mt-0.5 shrink-0 text-amber-500" />
            <span className="min-w-0">
              <span className="font-bold tabular-nums">{qtyLabel(i.qty)}×</span>{' '}
              <span className={isDark ? 'text-slate-200' : 'text-slate-800'}>{i.name}</span>
              {i.sku && <span className="text-slate-400 font-mono text-[10px]"> · {i.sku}</span>}
            </span>
          </span>
          {showValues && i.total != null && Number(i.total) > 0 && (
            <span className="shrink-0 font-semibold tabular-nums text-slate-400">{BRL(i.total)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
