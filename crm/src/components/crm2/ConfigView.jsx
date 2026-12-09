import React, { useCallback, useEffect, useState } from 'react';
import { c2, useUi, Section, Empty, ErrorBox, fdatetime, ROLE_LABELS } from './shared';

const ANCHOR = { venda: 'após a venda', entrega: 'após a entrega', instalacao: 'após a instalação', campanha: 'na campanha' };

/** Configuração do CRM 2.0 (só administradores): capacidade, contatos, régua e modelos de mensagem versionados. */
export default function ConfigView() {
  const ui = useUi();
  const [settings, setSettings] = useState(null);
  const [cadence, setCadence] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, c, t] = await Promise.all([c2('/settings'), c2('/cadence'), c2('/templates')]);
      setSettings(s); setCadence(c); setTemplates(t);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (key, value) => {
    setError(''); setInfo('');
    try { await c2(`/settings/${key}`, { method: 'PUT', body: { value } }); setInfo('Configuração salva.'); await load(); } catch (e) { setError(e.message); }
  };
  if (!settings) return <><ErrorBox error={error} /><Empty>Carregando configuração…</Empty></>;
  const contacts = settings.contacts || {};
  const assignees = settings.assignees || {};
  const job = settings.last_daily_job;

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      <ErrorBox error={error} />
      {info && <div className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500/10 border border-emerald-500/40 text-emerald-300">{info}</div>}

      <div className="grid md:grid-cols-2 gap-3">
        <Section title="Capacidade do Reconecta">
          <NumField label="Abordagens por dia útil · pós-vendas" value={settings.reconecta_daily_capacity} onSave={(v) => save('reconecta_daily_capacity', v)} />
          <NumField label="Abordagens por dia útil · comercial" value={settings.reconecta_daily_capacity_comercial ?? 3} onSave={(v) => save('reconecta_daily_capacity_comercial', v)} />
          <NumField label="Pausa após D7 sem resposta (dias)" value={settings.reconecta_pause_days} onSave={(v) => save('reconecta_pause_days', v)} />
        </Section>
        <Section title="Contatos e responsáveis">
          <ObjField fields={[['telefone_posvenda', 'Telefone do pós-vendas (vai nas mensagens)'], ['nome_comercial', 'Nome do comercial (vai nas mensagens)']]}
            value={contacts} onSave={(v) => save('contacts', v)} />
          <div className="h-3" />
          <ObjField fields={[['posvenda', 'ID do usuário do pós-vendas'], ['comercial', 'ID do usuário do comercial']]}
            value={assignees} onSave={(v) => save('assignees', v)} />
          {job && <div className={`text-[10px] mt-3 ${ui.muted}`}>Último job diário: {job.date} · {job.tasks_created} tarefas · {job.reconecta_selected} abordagens · {job.ms} ms</div>}
        </Section>
      </div>

      <Section title="Régua de relacionamento (versão ativa)">
        {cadence.length === 0 ? <Empty>Sem régua.</Empty> : (
          <table className="w-full text-xs">
            <thead><tr className={`text-left text-[10px] uppercase ${ui.muted}`}><th className="py-1">Régua</th><th>Passo</th><th>Quando</th><th>Ação</th><th>Responsável</th><th>Canal</th><th>Modelo</th></tr></thead>
            <tbody>
              {cadence.map((r) => (
                <tr key={r.id} className={ui.row}>
                  <td className="py-1.5 font-bold">{r.cadence} v{r.version}</td>
                  <td className="font-mono">{r.step_code}</td>
                  <td>{r.offset_days ? `${r.offset_days}d` : ''}{r.offset_hours ? ` ${r.offset_hours}h` : ''} {ANCHOR[r.anchor] || r.anchor}{r.only_if_installation ? ' (se instalação)' : ''}</td>
                  <td>{r.action}{r.is_offer && <span className="ml-1 px-1 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-black">oferta</span>}</td>
                  <td>{ROLE_LABELS[r.role] || r.role}</td>
                  <td className={ui.muted}>{r.channel}</td>
                  <td className="font-mono">{r.template_code || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Modelos de mensagem (cada edição vira uma nova versão)">
        <div className={`text-[11px] mb-2 ${ui.muted}`}>Variáveis: {'{{nome}}'}, {'{{produto}}'}, {'{{telefone_posvenda}}'}, {'{{nome_comercial}}'}. Variável sem valor aparece como [variavel] e bloqueia o envio.</div>
        <div className="space-y-2">
          {templates.map((t) => (
            <div key={t.code} className={`p-3 rounded-xl ${ui.soft}`}>
              <div className="flex items-center justify-between gap-2">
                <div><span className={`font-black text-xs ${ui.strong}`}>{t.title}</span> <span className={`text-[10px] font-mono ${ui.muted}`}>{t.code} · v{t.version} · {fdatetime(t.created_at)}</span></div>
                {edit?.code !== t.code && <button type="button" onClick={() => setEdit({ code: t.code, title: t.title, channel: t.channel, body: t.body })} className={`${ui.btn} ${ui.ghost} !py-1`}>Editar</button>}
              </div>
              {edit?.code === t.code ? (
                <div className="mt-2 space-y-2">
                  <input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} className={ui.input} />
                  <textarea rows={6} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} className={ui.input} />
                  <div className="flex gap-2">
                    <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={async () => {
                      setError('');
                      try { await c2(`/templates/${t.code}`, { method: 'POST', body: edit }); setEdit(null); setInfo(`Modelo ${t.code} salvo como nova versão.`); await load(); } catch (e) { setError(e.message); }
                    }}>Salvar nova versão</button>
                    <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={() => setEdit(null)}>Cancelar</button>
                  </div>
                </div>
              ) : <div className={`text-[11px] mt-1.5 whitespace-pre-wrap ${ui.muted}`}>{t.body}</div>}
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

function NumField({ label, value, onSave }) {
  const ui = useUi();
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return (
    <div className="flex items-center gap-2 py-1">
      <span className="text-xs flex-1">{label}</span>
      <input type="number" min="0" value={v} onChange={(e) => setV(e.target.value)} className={`${ui.input} !w-20`} />
      <button type="button" disabled={String(v) === String(value)} onClick={() => onSave(Number(v))} className={`${ui.btn} ${ui.ghost} !py-1.5`}>Salvar</button>
    </div>
  );
}

function ObjField({ fields, value, onSave }) {
  const ui = useUi();
  const [v, setV] = useState(value || {});
  useEffect(() => setV(value || {}), [value]);
  return (
    <div className="space-y-1.5">
      {fields.map(([k, label]) => (
        <div key={k}>
          <div className={`text-[10px] font-bold mb-0.5 ${ui.muted}`}>{label}</div>
          <input value={v[k] || ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={ui.input} />
        </div>
      ))}
      <button type="button" onClick={() => onSave(v)} className={`${ui.btn} ${ui.ghost}`}>Salvar</button>
    </div>
  );
}
