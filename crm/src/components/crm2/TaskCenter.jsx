import React, { useCallback, useEffect, useState } from 'react';
import { MessageCircle, AlertTriangle, Clock, Ban, Send, CheckCircle2, CalendarClock, UserCog, X, RefreshCw } from 'lucide-react';
import {
  c2, qs, useUi, Stat, Drawer, Section, Empty, ErrorBox, AbcBadge, PriorityBadge, fdate, fdatetime,
  RESULT_LABELS, ROLE_LABELS, waLink,
} from './shared';
import CustomerDrawer from './CustomerDrawer';

const VIEWS = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'atrasadas', label: 'Atrasadas' },
  { id: 'futuras', label: 'Futuras' },
  { id: 'abertas', label: 'Todas abertas' },
  { id: 'concluidas', label: 'Concluídas' },
];
const STATUS_LABELS = {
  pendente: 'Pendente', em_andamento: 'Em andamento', aguardando_resposta: 'Aguardando resposta',
  reagendada: 'Reagendada', concluida: 'Concluída', cancelada: 'Cancelada',
};

export default function TaskCenter() {
  const ui = useUi();
  const [view, setView] = useState('hoje');
  const [role, setRole] = useState('');
  const [type, setType] = useState('');
  const [counters, setCounters] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [customerId, setCustomerId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [c, t] = await Promise.all([
        c2(`/tasks/counters${qs({ assignee_role: role })}`),
        c2(`/tasks${qs({ view, assignee_role: role, type })}`),
      ]);
      setCounters(c); setTasks(t);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }, [view, role, type]);
  useEffect(() => { load(); }, [load]);

  const pick = (v, t = '') => { setView(v); setType(t); };

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
        <Stat label="Hoje" value={counters?.hoje ?? '—'} tone="amber" onClick={() => pick('hoje')} active={view === 'hoje' && !type} />
        <Stat label="Atrasadas" value={counters?.atrasadas ?? '—'} tone="danger" onClick={() => pick('atrasadas')} active={view === 'atrasadas'} />
        <Stat label="Futuras" value={counters?.futuras ?? '—'} onClick={() => pick('futuras')} active={view === 'futuras'} />
        <Stat label="Pendências" value={counters?.pendencias ?? '—'} tone="danger" hint="bloqueiam ofertas" onClick={() => pick('abertas', 'pendencia')} active={type === 'pendencia'} />
        <Stat label="Reconecta" value={counters?.resgate ?? '—'} tone="sky" onClick={() => pick('abertas', 'reconecta:')} active={type === 'reconecta:'} />
        <Stat label="Oportunidades" value={counters?.oportunidades ?? '—'} tone="green" onClick={() => pick('abertas', 'oportunidade')} active={type === 'oportunidade'} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" onClick={() => pick(v.id)}
            className={`${ui.btn} ${view === v.id && !type ? ui.primary : ui.ghost}`}>{v.label}</button>
        ))}
        <div className="flex-1" />
        <select value={role} onChange={(e) => setRole(e.target.value)} className={`${ui.input} !w-auto`}>
          <option value="">Todos os responsáveis</option>
          <option value="posvenda">Pós-vendas (Nathalia)</option>
          <option value="comercial">Comercial</option>
        </select>
        <button type="button" onClick={load} className={`${ui.btn} ${ui.ghost}`} title="Atualizar"><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>

      <ErrorBox error={error} />

      <div className={`rounded-2xl overflow-hidden ${ui.card}`}>
        {loading ? <Empty>Carregando tarefas…</Empty> : tasks.length === 0 ? <Empty>Nenhuma tarefa nesta visão. 🎉</Empty> : (
          <div>
            {tasks.map((t) => (
              <button key={t.id} type="button" onClick={() => setOpenId(t.id)}
                className={`w-full text-left px-4 py-3 flex items-center gap-3 cursor-pointer ${ui.row}`}>
                <PriorityBadge p={t.priority} />
                <AbcBadge abc={t.abc} />
                <div className="min-w-0 flex-1">
                  <div className={`text-xs font-bold truncate ${ui.strong}`}>{t.customer_name}</div>
                  <div className={`text-[11px] truncate ${ui.muted}`}>{t.title}</div>
                </div>
                <div className="hidden md:flex items-center gap-1.5">
                  {t.blocked_by_issue && <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-red-500/20 text-red-300">oferta bloqueada</span>}
                  {t.is_offer && !t.blocked_by_issue && <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-emerald-500/15 text-emerald-300">oferta</span>}
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${ui.ghost}`}>{ROLE_LABELS[t.assignee_role] || t.assignee_role || '—'}</span>
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${ui.ghost}`}>{STATUS_LABELS[t.status] || t.status}</span>
                </div>
                <div className={`text-[11px] font-bold w-24 text-right ${t.is_overdue ? 'text-red-400' : ui.muted}`}>
                  {t.is_overdue && <Clock className="w-3 h-3 inline mr-1" />}{fdatetime(t.due_at)}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {openId && (
        <TaskDrawer taskId={openId} onClose={() => setOpenId(null)} onChanged={load}
          onOpenCustomer={(id) => setCustomerId(id)} />
      )}
      {customerId && <CustomerDrawer customerId={customerId} onClose={() => setCustomerId(null)} />}
    </div>
  );
}

function TaskDrawer({ taskId, onClose, onChanged, onOpenCustomer }) {
  const ui = useUi();
  const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(null); // complete | reschedule | delegate | cancel
  const [form, setForm] = useState({ result: '', notes: '', next_action: '', satisfaction: '', product: '', quantity: '', desired_date: '', estimated_value: '', due_at: '', reason: '', assignee_role: 'comercial' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const load = useCallback(async () => {
    try {
      const d = await c2(`/tasks/${taskId}/open`);
      setData(d); setMessage(d.message || '');
      onChanged();
    } catch (e) { setError(e.message); }
  }, [taskId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const run = async (fn, okClose = true) => {
    setBusy(true); setError('');
    try { await fn(); onChanged(); if (okClose) onClose(); else await load(); } catch (e) { setError(e.message); }
    setBusy(false);
  };

  if (!data) return <Drawer title="Carregando tarefa…" onClose={onClose}><ErrorBox error={error} /></Drawer>;
  const t = data.task;
  const closed = ['concluida', 'cancelada'].includes(t.status);
  const missing = (message.match(/\[[a-z_]+\]/g) || []);
  const wa = waLink(data.customer?.phone || data.customer?.phone2, message);
  const needsNeed = ['necessidade', 'oportunidade'].includes(form.result);

  return (
    <Drawer title={t.title} subtitle={`${t.type} · vence ${fdatetime(t.due_at)} · ${ROLE_LABELS[t.assignee_role] || '—'}`} onClose={onClose}>
      <div className="flex items-center gap-2 flex-wrap">
        <PriorityBadge p={t.priority} />
        <span className={`px-2 py-1 rounded-lg text-[11px] font-bold ${ui.ghost}`}>{STATUS_LABELS[t.status] || t.status}</span>
        <button type="button" onClick={() => onOpenCustomer(t.customer_id)} className={`${ui.btn} ${ui.ghost}`}>
          Ficha: {data.customer?.fantasy_name || data.customer?.name || 'cliente'}
        </button>
        {!data.customer?.phone && !data.customer?.phone2 && <span className="text-[11px] font-bold text-amber-400">Sem telefone cadastrado</span>}
      </div>
      {data.contact_blocked && <Warn icon={Ban}>{data.contact_blocked}</Warn>}
      {data.blocked && <Warn icon={AlertTriangle}>{data.blocked}</Warn>}

      {t.kind === 'contato' && (
        <Section title={`Mensagem${data.template ? ` · modelo ${data.template.code} v${data.template.version}` : ''}`}>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={8} disabled={closed}
            className={`${ui.input} font-medium leading-relaxed`} />
          {missing.length > 0 && (
            <div className="mt-2 text-[11px] font-bold text-amber-400">Preencha antes de enviar: {missing.join(', ')}</div>
          )}
          {!closed && (
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={wa || undefined} target="_blank" rel="noreferrer"
                className={`${ui.btn} ${ui.ghost} inline-flex items-center gap-1.5 ${!wa || missing.length || data.contact_blocked ? 'pointer-events-none opacity-40' : ''}`}>
                <MessageCircle className="w-3.5 h-3.5" /> Abrir no WhatsApp
              </a>
              <button type="button" disabled={busy || missing.length > 0 || !!data.contact_blocked || (t.is_offer && !!data.blocked)}
                onClick={() => run(() => c2(`/tasks/${t.id}/sent`, { method: 'POST', body: { message } }), false)}
                className={`${ui.btn} ${ui.primary} inline-flex items-center gap-1.5`}>
                <Send className="w-3.5 h-3.5" /> Confirmar que enviei
              </button>
            </div>
          )}
          <div className={`mt-2 text-[10px] ${ui.muted}`}>Abrir o WhatsApp não registra o envio: confirme depois de mandar a mensagem.</div>
        </Section>
      )}

      {!closed && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setMode('complete')} className={`${ui.btn} ${mode === 'complete' ? ui.primary : ui.ghost} inline-flex items-center gap-1.5`}><CheckCircle2 className="w-3.5 h-3.5" /> Concluir</button>
          <button type="button" onClick={() => setMode('reschedule')} className={`${ui.btn} ${mode === 'reschedule' ? ui.primary : ui.ghost} inline-flex items-center gap-1.5`}><CalendarClock className="w-3.5 h-3.5" /> Reagendar</button>
          <button type="button" onClick={() => setMode('delegate')} className={`${ui.btn} ${mode === 'delegate' ? ui.primary : ui.ghost} inline-flex items-center gap-1.5`}><UserCog className="w-3.5 h-3.5" /> Delegar</button>
          <button type="button" onClick={() => setMode('cancel')} className={`${ui.btn} ${ui.danger} inline-flex items-center gap-1.5`}><X className="w-3.5 h-3.5" /> Cancelar</button>
        </div>
      )}

      {mode === 'complete' && !closed && (
        <Section title="Resultado do contato">
          <div className="grid grid-cols-2 gap-2">
            <select value={form.result} onChange={set('result')} className={`${ui.input} col-span-2`}>
              <option value="">Selecione o resultado…</option>
              {Object.entries(RESULT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input placeholder="Satisfação (1 a 5)" type="number" min="1" max="5" value={form.satisfaction} onChange={set('satisfaction')} className={ui.input} />
            <input placeholder="Próxima ação" value={form.next_action} onChange={set('next_action')} className={ui.input} />
            <textarea placeholder={form.result === 'pendencia' ? 'Descreva a pendência (vira tarefa P0)' : 'Observações'} rows={3} value={form.notes} onChange={set('notes')} className={`${ui.input} col-span-2`} />
            {needsNeed && (<>
              <input placeholder="Produto desejado *" value={form.product} onChange={set('product')} className={`${ui.input} col-span-2`} />
              <input placeholder="Quantidade" type="number" value={form.quantity} onChange={set('quantity')} className={ui.input} />
              <input type="date" value={form.desired_date} onChange={set('desired_date')} className={ui.input} />
              <input placeholder="Valor estimado (R$)" type="number" value={form.estimated_value} onChange={set('estimated_value')} className={`${ui.input} col-span-2`} />
              <div className={`col-span-2 text-[10px] ${ui.muted}`}>Cria a necessidade, um card no funil Comercial e uma tarefa para o comercial.</div>
            </>)}
          </div>
          <button type="button" disabled={busy || !form.result || (needsNeed && !form.product)}
            onClick={() => run(() => c2(`/tasks/${t.id}/complete`, { method: 'POST', body: {
              result: form.result, notes: form.notes || undefined, next_action: form.next_action || undefined,
              satisfaction: form.satisfaction ? Number(form.satisfaction) : undefined,
              need: needsNeed ? { product: form.product, quantity: form.quantity ? Number(form.quantity) : undefined,
                desired_date: form.desired_date || undefined, estimated_value: form.estimated_value ? Number(form.estimated_value) : undefined } : undefined,
            } }))}
            className={`${ui.btn} ${ui.primary} mt-3`}>Registrar resultado</button>
        </Section>
      )}
      {mode === 'reschedule' && !closed && (
        <Section title="Reagendar">
          <div className="grid grid-cols-2 gap-2">
            <input type="datetime-local" value={form.due_at} onChange={set('due_at')} className={ui.input} />
            <input placeholder="Motivo" value={form.reason} onChange={set('reason')} className={ui.input} />
          </div>
          <button type="button" disabled={busy || !form.due_at}
            onClick={() => run(() => c2(`/tasks/${t.id}/reschedule`, { method: 'POST', body: { due_at: new Date(form.due_at).toISOString(), reason: form.reason } }))}
            className={`${ui.btn} ${ui.primary} mt-3`}>Reagendar</button>
        </Section>
      )}
      {mode === 'delegate' && !closed && (
        <Section title="Delegar">
          <div className="grid grid-cols-2 gap-2">
            <select value={form.assignee_role} onChange={set('assignee_role')} className={ui.input}>
              <option value="posvenda">Pós-vendas</option><option value="comercial">Comercial</option>
            </select>
            <input placeholder="Motivo" value={form.reason} onChange={set('reason')} className={ui.input} />
          </div>
          <button type="button" disabled={busy}
            onClick={() => run(() => c2(`/tasks/${t.id}/delegate`, { method: 'POST', body: { assignee_role: form.assignee_role, reason: form.reason } }))}
            className={`${ui.btn} ${ui.primary} mt-3`}>Delegar</button>
        </Section>
      )}
      {mode === 'cancel' && !closed && (
        <Section title="Cancelar tarefa">
          <input placeholder="Motivo do cancelamento *" value={form.reason} onChange={set('reason')} className={ui.input} />
          <button type="button" disabled={busy || !form.reason.trim()}
            onClick={() => run(() => c2(`/tasks/${t.id}/cancel`, { method: 'POST', body: { reason: form.reason } }))}
            className={`${ui.btn} ${ui.danger} mt-3`}>Cancelar tarefa</button>
        </Section>
      )}

      <ErrorBox error={error} />
      <TaskEvents taskId={t.id} />
      {closed && <div className={`text-xs ${ui.muted}`}>Resultado: <b>{RESULT_LABELS[t.result] || t.result || '—'}</b> · {fdate(t.completed_at)}</div>}
    </Drawer>
  );
}

function TaskEvents({ taskId }) {
  const ui = useUi();
  const [events, setEvents] = useState([]);
  useEffect(() => { c2(`/tasks/${taskId}/events`).then(setEvents).catch(() => {}); }, [taskId]);
  if (!events.length) return null;
  return (
    <Section title="Histórico da tarefa">
      <div className="space-y-1">
        {events.map((e) => (
          <div key={e.id} className={`text-[11px] flex gap-2 ${ui.muted}`}>
            <span className="w-24 shrink-0">{fdatetime(e.created_at)}</span>
            <span className={`font-bold ${ui.strong}`}>{e.action}</span>
            <span className="truncate">{e.user_id || ''}</span>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Warn({ icon: Icon, children }) {
  return (
    <div className="px-3 py-2 rounded-xl text-xs font-bold bg-red-500/10 border border-red-500/40 text-red-300 flex items-center gap-2">
      <Icon className="w-4 h-4 shrink-0" />{children}
    </div>
  );
}
