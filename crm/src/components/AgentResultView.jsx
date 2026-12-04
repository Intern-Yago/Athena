import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Sparkles,
  MessageSquare,
  Send,
  FileText,
  User,
  Building2,
  MapPin,
  Cpu,
  ExternalLink
} from 'lucide-react';

function fmtDuration(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return '—';
  const s = Math.max(0, Math.round(Number(seconds)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${m}m ${remS}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${remM}m`;
}

export default function AgentResultView({ agentType, output, isDark }) {
  if (!output) return null;

  if (output.error) {
    return (
      <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-bold">
        Erro na execução: {output.error}
      </div>
    );
  }

  const cardBg = isDark ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  // 1. Kommo Analyzer Results
  if (agentType === 'kommo_analyzer' || Array.isArray(output.results) || output.parsed) {
    const fallbackTalkId = output.talk_id || (output.targetRef && String(output.targetRef).startsWith('talk:') ? String(output.targetRef).replace('talk:', '') : null);
    const results = output.results || (output.parsed ? [{
      parsed: output.parsed,
      omieNoteStatus: output.omieNoteStatus,
      contactName: output.contactName || output.parsed?.contactName,
      talk_id: fallbackTalkId,
      lead_id: output.lead_id || null,
      modelUsed: output.modelUsed,
      tokensUsed: output.tokensUsed,
    }] : []);
    if (results.length === 0) {
      return (
        <div className={`p-4 rounded-xl border text-xs ${cardBg}`}>
          Nenhuma conversa nova/pendente encontrada para analisar neste ciclo.
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs font-bold">
          <span>{results.length} conversa(s) analisada(s)</span>
        </div>

        {results.map((item, idx) => {
          const p = item.parsed || {};
          const displayTalkId = item.talk_id || fallbackTalkId;
          const kommoUrl = item.lead_id
            ? `https://lidianeathenaconsultoriacombr.kommo.com/leads/detail/${item.lead_id}`
            : 'https://lidianeathenaconsultoriacombr.kommo.com/chats';
          return (
            <div key={displayTalkId || idx} className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
              {/* Top Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/40">
                <div className="flex items-center gap-2 flex-wrap">
                  <User className="w-4 h-4 text-amber-500" />
                  <span className="font-black text-sm">{item.contactName || (displayTalkId ? `Talk #${displayTalkId}` : 'Conversa Kommo')}</span>
                  {displayTalkId && <span className={`text-[11px] ${muted}`}>Talk #{displayTalkId}</span>}
                  <a
                    href={kommoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border border-amber-500/30 text-[10px] font-bold inline-flex items-center gap-1 transition"
                  >
                    Abrir no Kommo
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  {p.conversation_category && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 uppercase">
                      {({
                        lead_comercial: 'Lead Comercial',
                        contratacao_rh: 'Contratação / RH',
                        fornecedor: 'Fornecedor',
                        logistica_entrega: 'Logística',
                        suporte_assistencia: 'Assistência',
                        parceria_outros: 'Outros',
                      }[p.conversation_category] || p.conversation_category)}
                    </span>
                  )}
                  {(() => {
                    const out = p.attendance_status || (p.converted ? 'venda' : 'em_aberto');
                    const outMeta = out === 'venda'
                      ? { label: 'Convertido / Venda', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' }
                      : out === 'follow_up'
                        ? { label: 'Follow-up Futuro', cls: 'bg-purple-500/15 text-purple-400 border-purple-500/30' }
                        : out === 'finalizado'
                          ? { label: 'Atendimento Finalizado', cls: 'bg-slate-500/20 text-slate-300 border-slate-500/30' }
                          : { label: 'Em aberto', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' };
                    return (
                      <span className={`px-2 py-0.5 rounded-full border ${outMeta.cls}`}>
                        {outMeta.label}
                      </span>
                    );
                  })()}
                  {item.modelUsed && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-400 border border-purple-500/30 flex items-center gap-1">
                      <Cpu className="w-2.5 h-2.5" />
                      {item.modelUsed} ({item.tokensUsed || 0} tok)
                    </span>
                  )}
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className={`p-2 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[10px] ${muted}`}>1ª Resposta</div>
                  <div className="font-black flex items-center gap-1 mt-0.5">
                    <Clock className="w-3 h-3 text-amber-500" />
                    {fmtDuration(p.first_response_seconds)}
                  </div>
                </div>
                <div className={`p-2 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[10px] ${muted}`}>Média Resposta</div>
                  <div className="font-black mt-0.5">{fmtDuration(p.avg_response_seconds)}</div>
                </div>
                <div className={`p-2 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[10px] ${muted}`}>Cidade / UF</div>
                  <div className="font-bold truncate mt-0.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-sky-400 shrink-0" />
                    {p.extracted_city || '—'}
                  </div>
                </div>
                <div className={`p-2 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[10px] ${muted}`}>Omie</div>
                  <div className="font-bold truncate mt-0.5">
                    {item.omieNoteStatus?.written
                      ? 'Nota gravada'
                      : item.omieNoteStatus?.reason || 'Sem vínculo'}
                  </div>
                </div>
              </div>

              {/* Products & Profile */}
              {Array.isArray(p.products_negotiated) && p.products_negotiated.length > 0 && (
                <div className="text-xs">
                  <span className={`font-bold ${muted}`}>Produtos citados: </span>
                  <span className="font-semibold">{p.products_negotiated.join(', ')}</span>
                </div>
              )}

              {(p.extracted_company || p.extracted_cnpj_cpf) && (
                <div className="text-xs flex flex-wrap gap-3">
                  {p.extracted_company && (
                    <span className="flex items-center gap-1"><Building2 className="w-3.5 h-3.5 text-amber-500" /> {p.extracted_company}</span>
                  )}
                  {p.extracted_cnpj_cpf && (
                    <span className="font-mono text-[11px]">Doc: {p.extracted_cnpj_cpf}</span>
                  )}
                </div>
              )}

              {p.client_profile && (
                <div className="text-xs">
                  <span className={`font-bold ${muted}`}>Perfil: </span>
                  <span>{p.client_profile}</span>
                </div>
              )}

              {/* Strengths & Improvements */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {Array.isArray(p.strengths) && p.strengths.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 space-y-1">
                    <div className="font-bold text-emerald-400 flex items-center gap-1 text-[11px]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Pontos Positivos
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {p.strengths.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                )}
                {Array.isArray(p.improvements) && p.improvements.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 space-y-1">
                    <div className="font-bold text-amber-400 flex items-center gap-1 text-[11px]">
                      <AlertTriangle className="w-3.5 h-3.5" /> Pontos de Melhoria
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {p.improvements.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                )}
              </div>

              {p.crm_detailed_note && (
                <div className={`p-3 rounded-xl border text-xs leading-relaxed ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`font-bold text-[10px] uppercase mb-1 flex items-center gap-1 ${muted}`}>
                    <FileText className="w-3 h-3" /> Relatório CRM
                  </div>
                  {p.crm_detailed_note}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  // 2. Instagram Comment Responder Results
  if (agentType === 'comment_responder' || Array.isArray(output.decisions)) {
    const decisions = output.decisions || [];
    if (decisions.length === 0) {
      return (
        <div className={`p-4 rounded-xl border text-xs ${cardBg}`}>
          Nenhum comentário pendente encontrado nos posts recentes.
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <div className="text-xs font-bold">
          {decisions.length} comentário(s) avaliado(s) {output.dryRun ? '(Modo Simulação / Dry-Run)' : '(Publicado)'}
        </div>
        {decisions.map((d, idx) => (
          <div key={d.commentId || idx} className={`p-3.5 rounded-xl border space-y-2 text-xs ${cardBg}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-black">@{d.username}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                d.status === 'success'
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : d.status === 'dry_run'
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-slate-500/15 text-slate-400'
              }`}>
                {d.decision?.intent} · {d.status}
              </span>
            </div>
            <div className={`italic ${muted}`}>"{d.commentText}"</div>
            {d.decision?.reply_text && (
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                <span className="font-bold text-emerald-400 flex items-center gap-1 text-[10px] mb-0.5">
                  <MessageSquare className="w-3 h-3" /> Resposta no Comentário:
                </span>
                {d.decision.reply_text}
              </div>
            )}
            {d.decision?.dm_text && (
              <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/20">
                <span className="font-bold text-sky-400 flex items-center gap-1 text-[10px] mb-0.5">
                  <Send className="w-3 h-3" /> DM Privada (Private Reply):
                </span>
                {d.decision.dm_text}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  // 3. Text / Hermes Agents
  if (typeof output.text === 'string' || output.output) {
    return (
      <div className={`p-4 rounded-xl border space-y-2 text-xs leading-relaxed ${cardBg}`}>
        {output.modelUsed && (
          <div className="flex items-center gap-2 text-[10px] font-bold text-amber-400">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{output.modelUsed} · {output.tokensUsed || 0} tokens</span>
          </div>
        )}
        <div className="whitespace-pre-wrap">{output.text || output.output}</div>
      </div>
    );
  }

  return (
    <pre className={`p-3 rounded-xl border text-[11px] overflow-x-auto ${cardBg}`}>
      {JSON.stringify(output, null, 2)}
    </pre>
  );
}
