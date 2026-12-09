import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCcw, Play, Square } from 'lucide-react';
import { c2, qs, useUi, Section, Empty, ErrorBox, Stat, AbcBadge, PriorityBadge, fdate, fdatetime, ROLE_LABELS } from './shared';

/** Operação Reconecta (seção 07): fila priorizada, seleção diária por capacidade e acompanhamento. */
export default function ReconectaView({ isAdmin, onNavigate }) {
  const ui = useUi();
  const [campaigns, setCampaigns] = useState([]);
  const [settings, setSettings] = useState({});
  const [sel, setSel] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: 'Reconecta Athena', minDays: 60 });

  const load = useCallback(async () => {
    setError('');
    try {
      const [c, s] = await Promise.all([c2('/campaigns'), c2('/settings')]);
      setCampaigns(c); setSettings(s);
      setSel((cur) => cur || c.find((x) => x.status === 'ativa')?.id || c[0]?.id || null);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!sel) { setTasks([]); return; }
    c2(`/tasks${qs({ campaign_id: sel, view: 'abertas' })}`).then(setTasks).catch((e) => setError(e.message));
  }, [sel, campaigns]);

  const act = async (fn, msg) => {
    setBusy(true); setError(''); setInfo('');
    try { const r = await fn(); setInfo(msg(r)); await load(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const camp = campaigns.find((c) => c.id === sel);

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      <div className={`p-4 rounded-2xl text-xs leading-relaxed ${ui.card}`}>
        <div className={`font-black text-sm mb-1 ${ui.strong}`}><RefreshCcw className="w-4 h-4 inline mr-1.5 text-amber-400" />Operação Reconecta</div>
        <span className={ui.muted}>
          Fila priorizada de compradores parados. Em cada dia útil o sistema separa <b>{settings.reconecta_daily_capacity ?? 5}</b> abordagens para o pós-vendas
          e <b>{settings.reconecta_daily_capacity_comercial ?? 3}</b> para o comercial (clientes estratégicos e curva A). Sequência: D0 → D7 → pausa de {settings.reconecta_pause_days ?? 90} dias,
          ou D30/D60/D90/D180 conforme a resposta. Ninguém marcado como "não contatar" entra na fila.
        </span>
      </div>

      {isAdmin && (
        <Section title="Nova campanha">
          <div className="flex flex-wrap gap-2 items-center">
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${ui.input} !w-64`} />
            <span className={`text-xs ${ui.muted}`}>clientes sem comprar há pelo menos</span>
            <input type="number" value={form.minDays} onChange={(e) => setForm({ ...form, minDays: e.target.value })} className={`${ui.input} !w-20`} />
            <span className={`text-xs ${ui.muted}`}>dias</span>
            <button type="button" disabled={busy} className={`${ui.btn} ${ui.primary}`}
              onClick={() => act(() => c2('/campaigns/reconecta', { method: 'POST', body: { name: form.name, minDays: Number(form.minDays) } }),
                (r) => `Campanha criada com ${r.members} clientes na fila.`)}>Criar campanha</button>
          </div>
        </Section>
      )}

      <ErrorBox error={error} />
      {info && <div className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500/10 border border-emerald-500/40 text-emerald-300">{info}</div>}

      {campaigns.length === 0 ? <Empty>Nenhuma campanha criada.</Empty> : (
        <div className="grid md:grid-cols-3 gap-2.5">
          {campaigns.map((c) => (
            <button key={c.id} type="button" onClick={() => setSel(c.id)}
              className={`text-left p-3.5 rounded-2xl cursor-pointer ${ui.card} ${sel === c.id ? 'ring-2 ring-amber-500' : ''}`}>
              <div className="flex items-center justify-between">
                <div className={`font-black text-xs ${ui.strong}`}>{c.name}</div>
                <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${c.status === 'ativa' ? 'bg-emerald-500/15 text-emerald-300' : ui.ghost}`}>{c.status}</span>
              </div>
              <div className={`text-[11px] mt-1 ${ui.muted}`}>desde {fdate(c.started_at)}</div>
              <div className="mt-2 h-1.5 rounded-full bg-slate-700/40 overflow-hidden">
                <div className="h-full bg-amber-500" style={{ width: `${c.members ? Math.round(100 * (c.members - c.in_queue) / c.members) : 0}%` }} />
              </div>
              <div className={`text-[11px] mt-1.5 ${ui.muted}`}>{c.members} clientes · {c.in_queue} na fila · <b className="text-emerald-400">{c.reconnected} reconectados</b></div>
            </button>
          ))}
        </div>
      )}

      {camp && (
        <>
          <div className="grid grid-cols-3 gap-2.5">
            <Stat label="Na campanha" value={camp.members} />
            <Stat label="Ainda na fila" value={camp.in_queue} tone="amber" />
            <Stat label="Reconectados" value={camp.reconnected} tone="green" hint={camp.members ? `${Math.round(100 * camp.reconnected / camp.members)}%` : ''} />
          </div>
          {isAdmin && camp.status === 'ativa' && (
            <div className="flex gap-2">
              <button type="button" disabled={busy} className={`${ui.btn} ${ui.ghost} inline-flex items-center gap-1.5`}
                onClick={() => act(() => c2(`/campaigns/${camp.id}/select`, { method: 'POST', body: { force: true } }),
                  (r) => (r.selected ? `${r.selected} abordagem(ns) separada(s) para hoje.` : `Nada novo separado${r.reason ? ` (${r.reason})` : ' — capacidade do dia já preenchida'}.`))}>
                <Play className="w-3.5 h-3.5" /> Separar abordagens de hoje</button>
              <button type="button" disabled={busy} className={`${ui.btn} ${ui.danger} inline-flex items-center gap-1.5`}
                onClick={() => window.confirm('Encerrar esta campanha?') && act(() => c2(`/campaigns/${camp.id}/close`, { method: 'POST' }), () => 'Campanha encerrada.')}>
                <Square className="w-3.5 h-3.5" /> Encerrar</button>
            </div>
          )}
          <Section title={`Abordagens em aberto (${tasks.length})`} right={
            <button type="button" onClick={() => onNavigate('/crm2/tarefas')} className={`${ui.btn} ${ui.ghost}`}>Ir para a central de tarefas</button>}>
            {tasks.length === 0 ? <Empty>Nenhuma abordagem aberta nesta campanha.</Empty> : tasks.map((t) => (
              <div key={t.id} className={`py-2 flex items-center gap-2 text-xs ${ui.row}`}>
                <PriorityBadge p={t.priority} /><AbcBadge abc={t.abc} />
                <span className={`flex-1 font-bold truncate ${ui.strong}`}>{t.customer_name}</span>
                <span className={ui.muted}>{t.type.replace('reconecta:', '').toUpperCase()}</span>
                <span className={ui.muted}>{ROLE_LABELS[t.assignee_role]}</span>
                <span className={t.is_overdue ? 'text-red-400 font-bold' : ui.muted}>{fdatetime(t.due_at)}</span>
              </div>
            ))}
          </Section>
        </>
      )}
    </div>
  );
}
