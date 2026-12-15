import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import CustomerProfilePage from './CustomerProfilePage';
import {
  Bot,
  Plus,
  Play,
  Pause,
  Settings2,
  Sparkles,
  Trash2,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  FileText,
  Cpu,
  X,
  Send,
  ShieldCheck,
  BarChart3,
  ExternalLink
} from 'lucide-react';
import AgentResultView from './AgentResultView';
import CommentPostsPanel from './CommentPostsPanel';

function fmtDur(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return '-';
  const s = Math.round(Number(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

const CATEGORY_BADGES = {
  lead_comercial: { label: 'Lead Comercial', cls: 'bg-sky-500/15 text-sky-400' },
  contratacao_rh: { label: 'Contratação / RH', cls: 'bg-purple-500/15 text-purple-400' },
  fornecedor: { label: 'Fornecedor', cls: 'bg-orange-500/15 text-orange-400' },
  logistica_entrega: { label: 'Logística', cls: 'bg-indigo-500/15 text-indigo-400' },
  suporte_assistencia: { label: 'Assistência', cls: 'bg-teal-500/15 text-teal-400' },
  parceria_outros: { label: 'Outros', cls: 'bg-slate-500/15 text-slate-400' },
};

const PAGE_SIZE = 15;

function PaginationBar({ page, totalItems, pageSize, onPageChange, isDark }) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);
  return (
    <div className={`flex items-center justify-between px-4 py-2.5 border-t text-xs ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
      <span>
        Mostrando <strong>{start}–{end}</strong> de <strong>{totalItems}</strong>
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'}`}
        >
          Anterior
        </button>
        <span className="font-mono text-[11px]">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'}`}
        >
          Próxima
        </button>
      </div>
    </div>
  );
}

const AGENT_TYPES = [
  { value: 'kommo_analyzer', label: 'Analisador Kommo × Omie (Automático)' },
  { value: 'comment_responder', label: 'Respondedor de Comentários (Instagram)' },
  { value: 'text_copy', label: 'Texto & Copywriting' },
  { value: 'sales_prospecting', label: 'Prospecção & Vendas (SDR)' },
  { value: 'post_sales', label: 'Relacionamento & Pós-venda' },
  { value: 'strategy', label: 'Estratégia & Mercado' },
  { value: 'finance_fiscal', label: 'Financeiro & Fiscal' },
  { value: 'tech_ops', label: 'Tecnologia & Operações' },
  { value: 'coordinator', label: 'Coordenador / Orquestrador' },
  { value: 'custom', label: 'Personalizado' },
];

const MODALITIES = [
  { value: 'text', label: 'Texto / Conversa' },
  { value: 'analysis', label: 'Análise & Auditoria' },
  { value: 'comments', label: 'Comentários Sociais' },
  { value: 'automation', label: 'Automação / ERP' },
];

export default function AgentAgencyView({
  runAgentInBackground,
  agentJobsRunning = [],
  pendingAgentResult = null,
  onConsumePendingResult,
}) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();

  const [agents, setAgents] = useState([]);
  const [runs, setRuns] = useState([]);
  const [totalRuns, setTotalRuns] = useState(0);
  const [runsLimit, setRunsLimit] = useState(100);
  const [defaultModelChain, setDefaultModelChain] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('agents'); // 'agents' | 'logs' | 'report' | 'running'
  const [kommoReport, setKommoReport] = useState(null);
  const [lastSyncAt, setLastSyncAt] = useState(null);
  const [runsPage, setRunsPage] = useState(1);
  const [reportPage, setReportPage] = useState(1);
  const [reportSearch, setReportSearch] = useState('');
  const [reportCategoryFilter, setReportCategoryFilter] = useState('all');
  const [reportStatusFilter, setReportStatusFilter] = useState('all');
  const [reportTrafficFilter, setReportTrafficFilter] = useState('all');
  const [reportTalkIdsFilter, setReportTalkIdsFilter] = useState(null);
  const [activeCustomerProfile, setActiveCustomerProfile] = useState(null);
  const [banner, setBanner] = useState(null);

  const openCrmCustomerProfile = async (customerId) => {
    if (!customerId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(customerId)}`, { headers: getAuthHeaders() });
      const data = await res.json();
      const cust = data?.data || data?.customer || (data?.id ? data : null);
      if (cust) {
        setTestingAgent(null);
        setTestOutput(null);
        setActiveCustomerProfile(cust);
      } else {
        showBanner('Ficha do cliente não encontrada no CRM.', 'error');
      }
    } catch (err) {
      showBanner('Erro ao abrir ficha no CRM: ' + err.message, 'error');
    }
  };

  // Modal Ranking de Produtos (Site + WPP)
  const [rankingModalOpen, setRankingModalOpen] = useState(false);
  const [rankingSearch, setRankingSearch] = useState('');
  const [rankingSort, setRankingSort] = useState('total'); // 'total' | 'site' | 'wpp'

  // Modal Criar / Editar
  const [editingAgent, setEditingAgent] = useState(null);
  const [postsAgentId, setPostsAgentId] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modal Testar / Executar
  const [testingAgent, setTestingAgent] = useState(null);
  const [testInput, setTestInput] = useState('');
  const [testOperatorNote, setTestOperatorNote] = useState('');
  const [testDryRun, setTestDryRun] = useState(true);
  const [testRunning, setTestRunning] = useState(false);
  const [testOutput, setTestOutput] = useState(null);

  const showBanner = (msg, type = 'success') => {
    setBanner({ msg, type });
    setTimeout(() => setBanner(null), 5000);
  };

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [aRes, rRes, repRes] = await Promise.all([
        fetch(`${API_BASE_URL}/crm/agents?_t=${Date.now()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/agent-runs?limit=${runsLimit}&_t=${Date.now()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/agents/kommo_analyzer/report?_t=${Date.now()}`, { headers: getAuthHeaders() }),
      ]);
      const aData = await aRes.json();
      const rData = await rRes.json();
      const repData = await repRes.json();
      if (aData.success) {
        setAgents(aData.data || []);
        setDefaultModelChain(aData.defaultModelChain || []);
      }
      if (rData.success) {
        setRuns(rData.data || []);
        setTotalRuns(rData.total ?? (rData.data || []).length);
      }
      if (repData.success) {
        setKommoReport(repData.data || null);
      }
      setLastSyncAt(new Date());
    } catch (err) {
      if (!silent) showBanner('Erro ao carregar Agência de Agentes: ' + err.message, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [API_BASE_URL, getAuthHeaders, runsLimit]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Atualização em tempo real sem precisar apertar F5 (polling silencioso a cada 5s)
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadData(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [loadData]);

  // Se o usuário clicou no toast global de conclusão, abre o resultado formatado na hora
  useEffect(() => {
    if (pendingAgentResult?.agent) {
      setTestingAgent(pendingAgentResult.agent);
      setTestOutput(pendingAgentResult.output);
      loadData();
      if (onConsumePendingResult) onConsumePendingResult();
    }
  }, [pendingAgentResult, loadData, onConsumePendingResult]);

  const openCreateModal = () => {
    setEditingAgent({
      id: '',
      name: '',
      role: '',
      agent_type: 'text_copy',
      modality: 'text',
      personality: '',
      system_prompt: '',
      model_chainText: (defaultModelChain.length ? defaultModelChain : ['gemini-3.5-flash-lite']).join('\n'),
      is_active: true,
      auto_run: false,
      interval_minutes: 15,
      config: { dry_run: true, auto_write_omie_notes: true },
    });
    setIsModalOpen(true);
  };

  const openEditModal = (agent) => {
    setEditingAgent({
      ...agent,
      model_chainText: Array.isArray(agent.model_chain) ? agent.model_chain.join('\n') : '',
      config: agent.config || {},
    });
    setIsModalOpen(true);
  };

  const handleSaveAgent = async (e) => {
    e.preventDefault();
    if (!editingAgent) return;
    setSaving(true);
    try {
      const model_chain = editingAgent.model_chainText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        name: editingAgent.name,
        role: editingAgent.role,
        agent_type: editingAgent.agent_type,
        modality: editingAgent.modality,
        personality: editingAgent.personality,
        system_prompt: editingAgent.system_prompt,
        model_chain,
        is_active: Boolean(editingAgent.is_active),
        auto_run: Boolean(editingAgent.auto_run),
        interval_minutes: Number(editingAgent.interval_minutes) || 15,
        config: editingAgent.config || {},
      };

      const isUpdate = Boolean(editingAgent.created_at);
      const url = isUpdate
        ? `${API_BASE_URL}/crm/agents/${editingAgent.id}`
        : `${API_BASE_URL}/crm/agents`;
      const res = await fetch(url, {
        method: isUpdate ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Falha ao salvar agente');

      showBanner(isUpdate ? 'Agente atualizado com sucesso!' : 'Novo agente criado na agência!');
      setIsModalOpen(false);
      await loadData();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleAutoRun = async (agent) => {
    try {
      const res = await fetch(`${API_BASE_URL}/crm/agents/${agent.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ auto_run: !agent.auto_run }),
      });
      const data = await res.json();
      if (data.success) {
        showBanner(`${agent.name}: execução automática ${!agent.auto_run ? 'ativada' : 'pausada'}.`);
        await loadData();
      }
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const handleDeleteAgent = async (agent) => {
    if (!window.confirm(`Excluir o agente "${agent.name}"?`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/agents/${agent.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        showBanner(`Agente ${agent.name} removido.`);
        await loadData();
      }
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const openTestModal = (agent) => {
    setTestingAgent(agent);
    setTestInput('');
    setTestDryRun(agent.config?.dry_run !== false);
    setTestOutput(null);
  };

  const handleRunTest = async () => {
    if (!testingAgent) return;
    setTestRunning(true);
    setTestOutput(null);
    try {
      const body =
        testingAgent.agent_type === 'comment_responder'
          ? { dryRunOverride: testDryRun, triggerType: 'manual' }
          : testingAgent.agent_type === 'kommo_analyzer'
            ? {
                targetTalkId: testInput ? Number(testInput) : null,
                force: Boolean(testInput || testOperatorNote.trim()),
                operatorNote: testOperatorNote.trim() || undefined,
                triggerType: 'manual',
              }
            : { input: testInput, triggerType: 'manual' };

      if (runAgentInBackground) {
        const result = await runAgentInBackground(testingAgent, body);
        setTestOutput(result);
        await loadData();
      } else {
        const res = await fetch(`${API_BASE_URL}/crm/agents/${testingAgent.id}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || 'Erro ao executar agente');
        setTestOutput(data.data);
        await loadData();
      }
    } catch (err) {
      setTestOutput({ error: err.message });
    } finally {
      setTestRunning(false);
    }
  };

  const cardBg = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const autoActiveAgents = agents.filter((a) => a.is_active && a.auto_run);
  const runningTotalCount = agentJobsRunning.length + autoActiveAgents.length;

  if (activeCustomerProfile) {
    return (
      <CustomerProfilePage
        customer={activeCustomerProfile}
        onBack={() => setActiveCustomerProfile(null)}
      />
    );
  }

  return (
    <>
    <div className="h-full overflow-y-auto">
    <div className="max-w-7xl mx-auto p-4 sm:p-6 pb-16 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <Bot className="w-5 h-5 text-amber-500" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight">
                Agência de Agentes IA
              </h1>
              <p className={`text-xs sm:text-sm ${mutedText}`}>
                Personas do Hermes + Analisador Automático Kommo/Omie + Comentários IG com fallback entre 7 modelos Gemini
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadData(false)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition ${
              isDark ? 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer shadow-md shadow-amber-500/20 transition"
          >
            <Plus className="w-4 h-4" />
            Novo Agente
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            banner.type === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-400'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
          }`}
        >
          {banner.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{banner.msg}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800/40 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('agents')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
            activeTab === 'agents'
              ? 'bg-amber-500 text-slate-950'
              : isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Agentes ({agents.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
            activeTab === 'logs'
              ? 'bg-amber-500 text-slate-950'
              : isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Histórico de Execuções ({totalRuns || runs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('report')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition flex items-center gap-1.5 ${
            activeTab === 'report'
              ? 'bg-amber-500 text-slate-950'
              : isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Relatórios ({kommoReport?.totalAnalyzed || 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('running')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition flex items-center gap-1.5 ${
            activeTab === 'running'
              ? 'bg-amber-500 text-slate-950'
              : runningTotalCount > 0
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25'
                : isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              runningTotalCount > 0 ? 'bg-emerald-400 animate-ping' : 'bg-slate-500'
            }`}
          />
          Em Execução ({runningTotalCount})
        </button>
      </div>

      <CommentPostsPanel agentId={postsAgentId || 'ig_commenter'} isOpen={Boolean(postsAgentId)} onClose={() => setPostsAgentId(null)} />

      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {agents.map((agent) => (
            <div key={agent.id} className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardBg}`}>
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-black text-base">{agent.name}</h3>
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                          agent.source === 'hermes'
                            ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                            : 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                        }`}
                      >
                        {agent.source === 'hermes' ? 'Hermes' : 'Athena IA'}
                      </span>
                    </div>
                    <p className={`text-xs mt-1 ${mutedText}`}>{agent.role}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
                    {agent.modality === 'comments' ? <MessageSquare className="w-3 h-3 inline mr-1" /> : <FileText className="w-3 h-3 inline mr-1" />}
                    {MODALITIES.find((m) => m.value === agent.modality)?.label || agent.modality}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
                    <Cpu className="w-3 h-3 inline mr-1" />
                    {Array.isArray(agent.model_chain) ? agent.model_chain.length : 0} modelos fallback
                  </span>
                  {agent.auto_run && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      <Clock className="w-3 h-3 inline mr-1" />
                      Auto ({agent.interval_minutes}m)
                    </span>
                  )}
                </div>

                {agent.personality && (
                  <p className={`text-xs line-clamp-2 ${mutedText}`}>{agent.personality}</p>
                )}

                <div className={`text-[11px] flex items-center justify-between pt-2 border-t ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-500'}`}>
                  <span>Execuções: <strong>{agent.total_runs || 0}</strong></span>
                  <span>Tokens: <strong>{(agent.total_tokens || 0).toLocaleString('pt-BR')}</strong></span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openTestModal(agent)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1 cursor-pointer transition"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Executar / Testar
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAutoRun(agent)}
                    title={agent.auto_run ? 'Pausar execução automática' : 'Ativar execução automática'}
                    className={`p-1.5 rounded-xl border cursor-pointer transition ${
                      agent.auto_run
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25'
                        : isDark ? 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white' : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {agent.auto_run ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {agent.agent_type === 'comment_responder' && (
                    <button
                      type="button"
                      onClick={() => setPostsAgentId(agent.id)}
                      className={`px-2 py-1.5 rounded-xl border cursor-pointer transition text-[11px] font-bold flex items-center gap-1 ${
                        isDark ? 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white' : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                      title="Em quais posts a IA responde comentários"
                    >
                      <Settings2 className="w-3.5 h-3.5" /> Posts
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(agent)}
                    className={`p-1.5 rounded-xl border cursor-pointer transition ${
                      isDark ? 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white' : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                    title="Configurar agente"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                  </button>
                  {agent.source !== 'hermes' && agent.id !== 'kommo_analyzer' && agent.id !== 'ig_commenter' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteAgent(agent)}
                      className="p-1.5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20 cursor-pointer transition"
                      title="Excluir agente"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-2 text-emerald-400 font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Atualização ao vivo (sem F5)</span>
            </div>
            {lastSyncAt && (
              <span className={`font-mono ${mutedText}`}>
                Sincronizado às {lastSyncAt.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
              </span>
            )}
          </div>
          <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={isDark ? 'bg-slate-950 text-slate-400' : 'bg-slate-50 text-slate-500'}>
                <tr>
                  <th className="p-3 font-bold">Data</th>
                  <th className="p-3 font-bold">Agente</th>
                  <th className="p-3 font-bold">Gatilho</th>
                  <th className="p-3 font-bold">Status</th>
                  <th className="p-3 font-bold">Modelo</th>
                  <th className="p-3 font-bold">Tokens</th>
                  <th className="p-3 font-bold">Resumo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {runs.slice((runsPage - 1) * PAGE_SIZE, runsPage * PAGE_SIZE).map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => {
                      const ag = agents.find((a) => a.id === r.agent_id) || {
                        id: r.agent_id,
                        name: r.agent_name || r.agent_id,
                        role: r.summary || '',
                        agent_type: r.agent_id === 'kommo_analyzer' ? 'kommo_analyzer' : r.agent_id === 'ig_commenter' ? 'comment_responder' : 'text_copy',
                      };
                      setTestingAgent(ag);
                      const basePayload = r.payload && typeof r.payload === 'object'
                        ? r.payload
                        : { text: r.summary };
                      setTestOutput({
                        ...basePayload,
                        targetRef: r.target_ref || basePayload.targetRef || null,
                        talk_id: basePayload.talk_id || (r.target_ref?.startsWith('talk:') ? r.target_ref.replace('talk:', '') : null),
                        lead_id: basePayload.lead_id || null,
                        contactName: basePayload.contactName || null,
                        modelUsed: basePayload.modelUsed || r.model_used,
                        tokensUsed: basePayload.tokensUsed || r.tokens_used,
                      });
                    }}
                    className="cursor-pointer hover:bg-amber-500/5 transition"
                    title="Clique para abrir detalhes formatados"
                  >
                    <td className="p-3 whitespace-nowrap">
                      {new Date(r.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
                    </td>
                    <td className="p-3 font-bold">{r.agent_name || r.agent_id}</td>
                    <td className="p-3">{r.trigger_type}</td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          r.status === 'success'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : r.status === 'dry_run'
                              ? 'bg-amber-500/15 text-amber-400'
                              : r.status === 'error'
                                ? 'bg-red-500/15 text-red-400'
                                : 'bg-slate-500/15 text-slate-400'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-[11px]">{r.model_used || '-'}</td>
                    <td className="p-3">{r.tokens_used || 0}</td>
                    <td className="p-3 max-w-md truncate" title={r.summary}>{r.summary}</td>
                  </tr>
                ))}
                {runs.length === 0 && (
                  <tr>
                    <td colSpan={7} className={`p-8 text-center ${mutedText}`}>
                      Nenhuma execução registrada ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={runsPage}
            totalItems={runs.length}
            pageSize={PAGE_SIZE}
            onPageChange={setRunsPage}
            isDark={isDark}
          />
          {totalRuns > runs.length && runsLimit < 500 && (
            <div className="p-3 border-t border-slate-800/40 flex items-center justify-center">
              <button
                type="button"
                onClick={() => setRunsLimit((l) => Math.min(500, l + 100))}
                className="px-4 py-1.5 rounded-xl bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 text-xs font-bold cursor-pointer"
              >
                Carregar mais execuções ({runs.length} de {totalRuns})
              </button>
            </div>
          )}
          </div>
        </div>
      )}

      {activeTab === 'report' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-2 text-emerald-400 font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Atualização ao vivo (sem F5)</span>
            </div>
            {lastSyncAt && (
              <span className={`font-mono ${mutedText}`}>
                Sincronizado às {lastSyncAt.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
              </span>
            )}
          </div>
          {!kommoReport ? (
            <div className={`rounded-2xl border p-8 text-center text-xs ${cardBg} ${mutedText}`}>
              Carregando relatório consolidado...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className={`rounded-2xl border p-4 ${cardBg}`}>
                  <div className={`text-[11px] font-bold uppercase ${mutedText}`}>Leads Comerciais</div>
                  <div className="text-2xl font-black mt-1">
                    {kommoReport.commercialCount ?? kommoReport.totalAnalyzed ?? 0}
                    <span className={`text-xs font-semibold ml-2 ${mutedText}`}>
                      / {kommoReport.totalAnalyzed || 0} total
                    </span>
                  </div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardBg}`}>
                  <div className={`text-[11px] font-bold uppercase ${mutedText}`}>Vendas / Conversões</div>
                  <div className="text-2xl font-black mt-1 text-emerald-400">
                    {kommoReport.convertedCount || 0}
                    <span className={`text-xs font-semibold ml-2 ${mutedText}`}>
                      ({(kommoReport.commercialCount || kommoReport.totalAnalyzed) ? Math.round((kommoReport.convertedCount / (kommoReport.commercialCount || kommoReport.totalAnalyzed)) * 100) : 0}%)
                    </span>
                  </div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardBg}`}>
                  <div className={`text-[11px] font-bold uppercase ${mutedText}`}>Média 1ª Resposta</div>
                  <div className="text-2xl font-black mt-1 text-amber-400">
                    {fmtDur(kommoReport.avgFirstResponseSeconds)}
                  </div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardBg}`}>
                  <div className={`text-[11px] font-bold uppercase ${mutedText}`}>Média Geral Resposta</div>
                  <div className="text-2xl font-black mt-1 text-sky-400">
                    {fmtDur(kommoReport.avgResponseSeconds)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                  <div className="text-xs font-black uppercase tracking-wider text-amber-400">
                    Principais Gargalos / Melhorias
                  </div>
                  {(kommoReport.topImprovements || []).length === 0 ? (
                    <div className={`text-xs ${mutedText}`}>Sem gargalos registrados ainda.</div>
                  ) : (
                    <ul className="space-y-1.5 text-xs">
                      {kommoReport.topImprovements.map((imp, idx) => (
                        <li key={idx} className="flex items-start justify-between gap-2">
                          <span className={isDark ? 'text-slate-200' : 'text-slate-700'}>• {imp.text}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {Array.isArray(imp.talkIds) && imp.talkIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (imp.talkIds.length === 1) {
                                    const targetItem = (kommoReport.items || []).find((it) => it.talk_id === imp.talkIds[0]);
                                    if (targetItem) {
                                      const kommoAgent = agents.find((a) => a.id === 'kommo_analyzer') || {
                                        id: 'kommo_analyzer',
                                        name: 'Analisador Kommo × Omie',
                                        role: 'Auditoria de Atendimento',
                                        agent_type: 'kommo_analyzer',
                                      };
                                      setTestingAgent(kommoAgent);
                                      setTestOutput({
                                        talk_id: targetItem.talk_id,
                                        lead_id: targetItem.lead_id,
                                        customer_id: targetItem.customer_id || null,
                                        contactName: targetItem.contactName,
                                        contactPhone: targetItem.contactPhone,
                                        converted: targetItem.converted,
                                        firstResponseSeconds: targetItem.first_response_seconds,
                                        avgResponseSeconds: targetItem.avg_response_seconds,
                                        productsNegotiated: targetItem.products_negotiated,
                                        omieNote: targetItem.omie_note,
                                        omieNoteStatus: targetItem.omieNoteStatus,
                                        parsed: targetItem.parsed,
                                      });
                                      return;
                                    }
                                  }
                                  setReportTalkIdsFilter(imp.talkIds);
                                  setReportPage(1);
                                }}
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 cursor-pointer"
                                title="Abrir ou filtrar as conversas onde esse gargalo ocorreu"
                              >
                                Ver onde errei
                              </button>
                            )}
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400">
                              {imp.count}x
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-black uppercase tracking-wider text-emerald-400">
                      Produtos Mais Negociados
                    </div>
                    <button
                      type="button"
                      onClick={() => setRankingModalOpen(true)}
                      className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer transition"
                    >
                      Ver Ranking (Site + WPP)
                    </button>
                  </div>
                  {(kommoReport.topProducts || []).length === 0 ? (
                    <div className={`text-xs ${mutedText}`}>Nenhum produto listado ainda.</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {kommoReport.topProducts.map((prod, idx) => (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          title={`WPP: ${prod.wppCount ?? prod.count} | Site: ${prod.siteCount ?? 0}`}
                        >
                          {prod.text} · WPP ({prod.wppCount ?? prod.count}){(prod.siteCount || 0) > 0 ? ` · Site (${prod.siteCount})` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Copiloto Executivo: Rigor Estatístico + Cotações Quentes Paradas (1-clique p/ Tarefa) */}
              {kommoReport.executiveInsights && (
                <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-black uppercase tracking-wider text-amber-400">
                        Inteligência Comercial & Copiloto de Retomada (Anti-Viés Estatístico)
                      </div>
                      <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                        {kommoReport.executiveInsights.macroConclusion?.headline}
                      </p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                      kommoReport.executiveInsights.macroConclusion?.canGeneralize
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-sky-500/15 text-sky-400'
                    }`}>
                      {kommoReport.executiveInsights.macroConclusion?.canGeneralize
                        ? `Confiança Estatística Alta (${kommoReport.executiveInsights.sampleSize} leads)`
                        : `Amostra: ${kommoReport.executiveInsights.sampleSize}/${kommoReport.executiveInsights.thresholds?.minLeadsForMacro || 30} leads`}
                    </span>
                  </div>

                  {kommoReport.executiveInsights.stockBreakdown && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {[
                        { key: 'vendido_sob_encomenda_fabrica', short: 'Vendido s/ Estoque (Encomenda/Fábrica)', color: 'text-emerald-400' },
                        { key: 'salvo_por_substituto', short: 'Salvo por Modelo Substituto', color: 'text-teal-400' },
                        { key: 'demanda_reprimida_aguardando_chegada', short: 'Quente Aguardando Chegada / Visita', color: 'text-amber-400' },
                        { key: 'perda_real_por_ruptura', short: 'Perda Real por Falta Pronta-Entrega', color: 'text-rose-400' },
                      ].map((b) => {
                        const bucket = kommoReport.executiveInsights.stockBreakdown[b.key] || { count: 0 };
                        return (
                          <div key={b.key} className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                            <p className={`text-[10px] font-bold ${mutedText}`}>{b.short}</p>
                            <p className={`text-base font-black tabular-nums mt-0.5 ${b.color}`}>{bucket.count}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {((kommoReport.executiveInsights.hotQuotesStalled?.length || 0) > 0 || (kommoReport.executiveInsights.waitingStockQueue?.length || 0) > 0) && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                        Oportunidades na Mesa — Retomada Comercial em 1 Clique
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {[
                          ...(kommoReport.executiveInsights.waitingStockQueue || []).map((q) => ({ ...q, _queueType: 'waiting_stock' })),
                          ...(kommoReport.executiveInsights.hotQuotesStalled || []).slice(0, 6).map((q) => ({ ...q, _queueType: 'stalled_quote' })),
                        ].map((q) => (
                          <div key={`${q._queueType}-${q.talk_id}`} className={`p-3 rounded-xl border flex items-start justify-between gap-2 text-xs ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                  q._queueType === 'waiting_stock' ? 'bg-amber-500/20 text-amber-400' : 'bg-rose-500/20 text-rose-400'
                                }`}>
                                  {q._queueType === 'waiting_stock' ? 'Aguardando Estoque / Visita' : `Parada há ${q.daysIdle}d`}
                                </span>
                                <strong className="truncate">{q.contactName} (#{q.talk_id})</strong>
                              </div>
                              {q.products?.length > 0 && (
                                <p className={`text-[11px] truncate ${mutedText}`}>Itens: {q.products.join(', ')}</p>
                              )}
                              {q.openValue > 0 && (
                                <p className="text-[11px] font-black text-emerald-400 tabular-nums">
                                  Na mesa: {Number(q.openValue).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const title = q._queueType === 'waiting_stock'
                                    ? `Avisar chegada / Visita — ${q.contactName} (Talk #${q.talk_id})`
                                    : `Retomar cotação parada (${q.daysIdle}d) — ${q.contactName} (Talk #${q.talk_id})`;
                                  const desc = `Itens: ${(q.products || []).join(', ') || 'Verificar Talk #' + q.talk_id}${q.openValue > 0 ? ` | Valor aberto: R$ ${q.openValue}` : ''}\n${q.note || ''}`;
                                  const res = await fetch(`${API_BASE_URL}/crm/tasks`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                                    body: JSON.stringify({
                                      customer_id: q.customer_id || null,
                                      title,
                                      description: desc.slice(0, 600),
                                      priority: 'P1',
                                      task_category: 'manual',
                                    }),
                                  });
                                  const j = await res.json();
                                  if (!j.success) throw new Error(j.error || 'Falha ao criar tarefa');
                                  showBanner(`Tarefa de retomada criada para ${q.contactName}!`);
                                } catch (err) {
                                  showBanner(err.message, 'error');
                                }
                              }}
                              className="shrink-0 px-2.5 py-1.5 rounded-lg text-[10px] font-black bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                            >
                              + Criar Tarefa
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {rankingModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setRankingModalOpen(false)}>
                  <div
                    className={`w-full max-w-3xl max-h-[85vh] overflow-hidden rounded-2xl border flex flex-col ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-900'}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="p-4 border-b border-slate-800/40 flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-black">Ranking de Produtos — Site + WhatsApp (Kommo)</h3>
                        <p className={`text-[11px] ${mutedText}`}>
                          Nomes normalizados (sem preço, parcelas ou frete), cruzando procuras no WhatsApp com pesquisas no catálogo do site.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRankingModalOpen(false)}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
                      >
                        Fechar
                      </button>
                    </div>
                    <div className="p-3 border-b border-slate-800/30 flex flex-wrap items-center gap-2">
                      <input
                        value={rankingSearch}
                        onChange={(e) => setRankingSearch(e.target.value)}
                        placeholder="Filtrar produto (ex: EAATA, MAH-4030, Thinktool, Sigma)..."
                        className={`flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border text-xs outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
                      />
                      <div className="flex items-center gap-1 text-[11px] font-bold">
                        {[
                          { id: 'total', label: 'Total' },
                          { id: 'site', label: 'Mais no Site' },
                          { id: 'wpp', label: 'Mais no WPP' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setRankingSort(opt.id)}
                            className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                              rankingSort === opt.id
                                ? 'bg-emerald-600 text-white'
                                : isDark ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="overflow-y-auto flex-1 p-3">
                      {(() => {
                        const q = rankingSearch.trim().toLowerCase();
                        const list = [...(kommoReport.productRanking || kommoReport.topProducts || [])]
                          .filter((p) => !q || String(p.text || '').toLowerCase().includes(q))
                          .sort((a, b) => {
                            if (rankingSort === 'site') return (b.siteCount || 0) - (a.siteCount || 0) || (b.wppCount || b.count || 0) - (a.wppCount || a.count || 0);
                            if (rankingSort === 'wpp') return (b.wppCount || b.count || 0) - (a.wppCount || a.count || 0) || (b.siteCount || 0) - (a.siteCount || 0);
                            return (b.totalCount || b.count || 0) - (a.totalCount || a.count || 0);
                          });
                        if (list.length === 0) {
                          return <div className={`text-xs text-center py-8 ${mutedText}`}>Nenhum produto encontrado para esse filtro.</div>;
                        }
                        return (
                          <table className="w-full text-xs">
                            <thead>
                              <tr className={`text-[10px] uppercase tracking-wider border-b ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                                <th className="py-2 px-2 text-left w-10">#</th>
                                <th className="py-2 px-2 text-left">Produto</th>
                                <th className="py-2 px-2 text-right">WPP (Kommo)</th>
                                <th className="py-2 px-2 text-right">Site (Pesquisas)</th>
                                <th className="py-2 px-2 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${isDark ? 'divide-slate-800/70' : 'divide-slate-100'}`}>
                              {list.map((p, i) => (
                                <tr key={`${p.text}-${i}`} className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                                  <td className={`py-2 px-2 font-black ${mutedText}`}>{i + 1}</td>
                                  <td className="py-2 px-2 font-bold">{p.text}</td>
                                  <td className="py-2 px-2 text-right font-black text-emerald-400">{p.wppCount ?? p.count ?? 0}</td>
                                  <td className="py-2 px-2 text-right font-black text-sky-400">{p.siteCount ?? 0}</td>
                                  <td className="py-2 px-2 text-right font-black">{p.totalCount ?? ((p.wppCount ?? p.count ?? 0) + (p.siteCount ?? 0))}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              )}

              {(() => {
                const trafficOptions = [...new Set((kommoReport.items || []).map((i) => i.traffic_source).filter(Boolean))];
                const hasActiveFilter = reportSearch.trim() || reportCategoryFilter !== 'all' || reportStatusFilter !== 'all' || reportTrafficFilter !== 'all' || (reportTalkIdsFilter && reportTalkIdsFilter.length > 0);
                const filteredReportItems = (kommoReport.items || []).filter((it) => {
                  if (reportTalkIdsFilter && reportTalkIdsFilter.length > 0 && !reportTalkIdsFilter.includes(it.talk_id)) return false;
                  if (reportCategoryFilter !== 'all' && (it.category || 'lead_comercial') !== reportCategoryFilter) return false;
                  if (reportStatusFilter !== 'all' && (it.attendance_status || 'em_aberto') !== reportStatusFilter) return false;
                  if (reportTrafficFilter !== 'all' && (it.traffic_source || '') !== reportTrafficFilter) return false;
                  if (reportSearch.trim()) {
                    const q = reportSearch.trim().toLowerCase();
                    const hay = `${it.contactName || ''} ${it.contactPhone || ''} #${it.talk_id} ${it.traffic_source || ''}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                  }
                  return true;
                });
                return (
                  <>
                    <div className={`rounded-2xl border p-3 flex flex-wrap items-center gap-2 text-xs ${cardBg}`}>
                      <input
                        value={reportSearch}
                        onChange={(e) => { setReportSearch(e.target.value); setReportPage(1); }}
                        placeholder="Buscar cliente, telefone ou #talk..."
                        className={`px-3 py-1.5 rounded-xl border min-w-[200px] flex-1 ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
                      />
                      <select
                        value={reportCategoryFilter}
                        onChange={(e) => { setReportCategoryFilter(e.target.value); setReportPage(1); }}
                        className={`px-2.5 py-1.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
                      >
                        <option value="all">Todas Categorias</option>
                        <option value="lead_comercial">Lead Comercial</option>
                        <option value="suporte_assistencia">Assistência</option>
                        <option value="fornecedor">Fornecedor</option>
                        <option value="logistica_entrega">Logística</option>
                        <option value="contratacao_rh">Contratação / RH</option>
                        <option value="parceria_outros">Outros</option>
                      </select>
                      <select
                        value={reportStatusFilter}
                        onChange={(e) => { setReportStatusFilter(e.target.value); setReportPage(1); }}
                        className={`px-2.5 py-1.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
                      >
                        <option value="all">Todos Status</option>
                        <option value="venda">Venda</option>
                        <option value="follow_up">Follow-up</option>
                        <option value="em_aberto">Em aberto</option>
                        <option value="finalizado">Finalizado</option>
                      </select>
                      <select
                        value={reportTrafficFilter}
                        onChange={(e) => { setReportTrafficFilter(e.target.value); setReportPage(1); }}
                        className={`px-2.5 py-1.5 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
                      >
                        <option value="all">Todas Origens</option>
                        {trafficOptions.map((src) => <option key={src} value={src}>{src}</option>)}
                      </select>
                      {hasActiveFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setReportSearch('');
                            setReportCategoryFilter('all');
                            setReportStatusFilter('all');
                            setReportTrafficFilter('all');
                            setReportTalkIdsFilter(null);
                            setReportPage(1);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-rose-400 font-bold cursor-pointer"
                        >
                          Limpar filtros ({filteredReportItems.length})
                        </button>
                      )}
                    </div>

                    <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className={isDark ? 'bg-slate-950/70 text-slate-400' : 'bg-slate-50 text-slate-500'}>
                            <tr>
                              <th className="p-3">Conversa / Cliente</th>
                              <th className="p-3">Status</th>
                              <th className="p-3">1ª Resp.</th>
                              <th className="p-3">Média Resp.</th>
                              <th className="p-3">Omie</th>
                              <th className="p-3">Auditado em</th>
                              <th className="p-3 text-right">Kommo</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/30">
                            {filteredReportItems.slice((reportPage - 1) * PAGE_SIZE, reportPage * PAGE_SIZE).map((item) => {
                        const kommoUrl = item.lead_id
                          ? `https://lidianeathenaconsultoriacombr.kommo.com/leads/detail/${item.lead_id}`
                          : 'https://lidianeathenaconsultoriacombr.kommo.com/chats';
                        return (
                          <tr
                            key={item.talk_id}
                            onClick={() => {
                              const kommoAgent = agents.find((a) => a.id === 'kommo_analyzer') || {
                                id: 'kommo_analyzer',
                                name: 'Analisador Kommo × Omie',
                                role: 'Auditoria de Atendimento',
                                agent_type: 'kommo_analyzer',
                              };
                              setTestingAgent(kommoAgent);
                              setTestOutput({
                                talk_id: item.talk_id,
                                lead_id: item.lead_id,
                                customer_id: item.customer_id || null,
                                contactName: item.contactName,
                                contactPhone: item.contactPhone,
                                converted: item.converted,
                                firstResponseSeconds: item.first_response_seconds,
                                avgResponseSeconds: item.avg_response_seconds,
                                productsNegotiated: item.products_negotiated,
                                omieNote: item.omie_note,
                                omieNoteStatus: item.omieNoteStatus,
                                parsed: item.parsed,
                              });
                            }}
                            className="cursor-pointer hover:bg-amber-500/5 transition"
                            title="Clique para abrir a análise detalhada"
                          >
                            <td className="p-3">
                              <div className="font-bold flex flex-wrap items-center gap-1.5">
                                {item.customer_id ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openCrmCustomerProfile(item.customer_id);
                                    }}
                                    className="text-left text-amber-400 hover:underline cursor-pointer"
                                    title="Abrir ficha completa no CRM interno"
                                  >
                                    {item.contactName}
                                  </button>
                                ) : (
                                  <span>{item.contactName ? `${item.contactName} ` : ''}</span>
                                )}
                                <span className="text-amber-400">#{item.talk_id}</span>
                                {item.traffic_source && item.traffic_source !== 'Não identificado' && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-sky-500/15 text-sky-400">
                                    {item.traffic_source}
                                  </span>
                                )}
                              </div>
                              {item.parsed?.resumo_crm && (
                                <div className={`text-[11px] max-w-md truncate ${mutedText}`}>
                                  {item.parsed.resumo_crm}
                                </div>
                              )}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    (CATEGORY_BADGES[item.category] || CATEGORY_BADGES.lead_comercial).cls
                                  }`}
                                >
                                  {(CATEGORY_BADGES[item.category] || CATEGORY_BADGES.lead_comercial).label}
                                </span>
                                {item.category === 'lead_comercial' && (() => {
                                  const out = item.attendance_status || (item.converted ? 'venda' : 'em_aberto');
                                  const outMeta = out === 'venda'
                                    ? { label: 'Venda', cls: 'bg-emerald-500/15 text-emerald-400' }
                                    : out === 'follow_up'
                                      ? { label: 'Follow-up', cls: 'bg-purple-500/15 text-purple-400' }
                                      : out === 'finalizado'
                                        ? { label: 'Finalizado', cls: 'bg-slate-500/20 text-slate-300' }
                                        : { label: 'Em aberto', cls: 'bg-amber-500/15 text-amber-400' };
                                  return (
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${outMeta.cls}`}>
                                      {outMeta.label}
                                    </span>
                                  );
                                })()}
                              </div>
                            </td>
                            <td className="p-3 font-mono">{fmtDur(item.first_response_seconds)}</td>
                            <td className="p-3 font-mono">{fmtDur(item.avg_response_seconds)}</td>
                            <td className="p-3 text-[11px]">
                              {typeof item.omieNoteStatus === 'string'
                                ? item.omieNoteStatus
                                : item.omieNoteStatus?.written
                                  ? `Gravada (${item.omieNoteStatus.codigoClienteOmie || 'OK'})`
                                  : item.omieNoteStatus?.reason || item.omieNoteStatus?.error || 'Sem vínculo'}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              {item.analyzed_at
                                ? new Date(item.analyzed_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
                                : '-'}
                            </td>
                            <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <a
                                href={kommoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 transition"
                              >
                                Abrir <ExternalLink className="w-3 h-3" />
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredReportItems.length === 0 && (
                        <tr>
                          <td colSpan={7} className={`p-8 text-center ${mutedText}`}>
                            Nenhuma conversa encontrada com os filtros atuais.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  page={reportPage}
                  totalItems={filteredReportItems.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setReportPage}
                  isDark={isDark}
                />
              </div>
                  </>
                );
              })()}
            </>
          )}
        </div>
      )}

      {activeTab === 'running' && (
        <div className="space-y-4">
          {runningTotalCount === 0 ? (
            <div className={`rounded-2xl border p-8 text-center text-xs ${cardBg} ${mutedText}`}>
              Nenhum agente em execução manual ou piloto automático no momento.
            </div>
          ) : (
            <>
              {agentJobsRunning.length > 0 && (
                <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                  <div className="px-4 py-2.5 border-b border-slate-800/40 text-[11px] font-black uppercase tracking-wider text-amber-400">
                    Processando Agora ({agentJobsRunning.length})
                  </div>
                  <div className="divide-y divide-slate-800/30">
                    {agentJobsRunning.map((job) => (
                      <div key={job.jobId} className="p-4 flex items-center justify-between gap-4 text-xs">
                        <div className="flex items-center gap-3">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping shrink-0" />
                          <div>
                            <div className="font-bold">{job.agentName || job.agentId}</div>
                            <div className={mutedText}>
                              {job.input ? `Alvo: ${job.input}` : 'Processando fila pendente...'}
                              {job.dryRun ? ' · Modo Simulação (Dry-Run)' : ' · Produção'}
                            </div>
                          </div>
                        </div>
                        <div className={`text-[11px] font-mono ${mutedText}`}>
                          Iniciado às {job.startedAt ? new Date(job.startedAt).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {autoActiveAgents.length > 0 && (
                <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                  <div className="px-4 py-2.5 border-b border-slate-800/40 text-[11px] font-black uppercase tracking-wider text-emerald-400">
                    Piloto Automático Ativo ({autoActiveAgents.length})
                  </div>
                  <div className="divide-y divide-slate-800/30">
                    {autoActiveAgents.map((ag) => (
                      <div key={ag.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                          <div>
                            <div className="font-bold flex items-center gap-2">
                              <span>{ag.name}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                Auto ({ag.interval_minutes}m)
                              </span>
                            </div>
                            <div className={mutedText}>
                              Execuções: <strong>{ag.total_runs || 0}</strong> · Última:{' '}
                              {ag.last_run_at
                                ? new Date(ag.last_run_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
                                : 'aguardando 1º ciclo'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openTestModal(ag)}
                            className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer transition"
                          >
                            Executar Agora
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleAutoRun(ag)}
                            className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer transition"
                          >
                            Pausar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
    </div>

      {/* Modal Criar / Editar Agente */}
      {isModalOpen && editingAgent && (
        <div className="fixed inset-0 z-50 h-screen w-screen bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">
                {editingAgent.created_at ? `Configurar Agente: ${editingAgent.name}` : 'Criar Novo Agente'}
              </h2>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAgent} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">Nome do Agente</label>
                  <input
                    required
                    value={editingAgent.name}
                    onChange={(e) => setEditingAgent({ ...editingAgent, name: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                    placeholder="Ex.: Sofia - Copy Anúncios"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">Função / Cargo</label>
                  <input
                    required
                    value={editingAgent.role}
                    onChange={(e) => setEditingAgent({ ...editingAgent, role: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                    placeholder="Ex.: Especialista em Google Ads e LPs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">Tipo de Agente</label>
                  <select
                    value={editingAgent.agent_type}
                    onChange={(e) => setEditingAgent({ ...editingAgent, agent_type: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                  >
                    {AGENT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">Modalidade</label>
                  <select
                    value={editingAgent.modality}
                    onChange={(e) => setEditingAgent({ ...editingAgent, modality: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                  >
                    {MODALITIES.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold block mb-1">Personalidade / Tom de Voz</label>
                <input
                  value={editingAgent.personality || ''}
                  onChange={(e) => setEditingAgent({ ...editingAgent, personality: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                  placeholder="Ex.: Direto, técnico e consultivo"
                />
              </div>

              <div>
                <label className="font-bold block mb-1">Prompt de Sistema / Treinamento</label>
                <textarea
                  rows={6}
                  required
                  value={editingAgent.system_prompt}
                  onChange={(e) => setEditingAgent({ ...editingAgent, system_prompt: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border font-mono text-[11px] ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                />
              </div>

              <div>
                <label className="font-bold block mb-1">Cadeia de Fallback (1 modelo por linha)</label>
                <textarea
                  rows={4}
                  value={editingAgent.model_chainText}
                  onChange={(e) => setEditingAgent({ ...editingAgent, model_chainText: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border font-mono text-[11px] ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingAgent.auto_run)}
                    onChange={(e) => setEditingAgent({ ...editingAgent, auto_run: e.target.checked })}
                  />
                  Execução automática em background
                </label>

                {editingAgent.auto_run && (
                  <div className="flex items-center gap-2">
                    <span className={mutedText}>A cada</span>
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      value={editingAgent.interval_minutes || 15}
                      onChange={(e) => setEditingAgent({ ...editingAgent, interval_minutes: Number(e.target.value) })}
                      className={`w-20 px-2 py-1 rounded-lg border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                    />
                    <span className={mutedText}>min</span>
                  </div>
                )}

                {editingAgent.agent_type === 'comment_responder' && (
                  <label className="flex items-center gap-2 font-bold cursor-pointer text-amber-400">
                    <input
                      type="checkbox"
                      checked={editingAgent.config?.dry_run !== false}
                      onChange={(e) =>
                        setEditingAgent({
                          ...editingAgent,
                          config: { ...(editingAgent.config || {}), dry_run: e.target.checked },
                        })
                      }
                    />
                    Modo Dry-Run (só simular, não publicar no IG)
                  </label>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800/40">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl font-bold border border-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl font-black bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : 'Salvar Agente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Executar / Testar Agente */}
      {testingAgent && (
        <div className="fixed inset-0 z-50 h-screen w-screen bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-black">Testar / Executar: {testingAgent.name}</h2>
                <p className={`text-xs ${mutedText}`}>{testingAgent.role}</p>
              </div>
              <button type="button" onClick={() => setTestingAgent(null)} className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {testingAgent.agent_type === 'comment_responder' ? (
              <div className="space-y-3 text-xs">
                <label className="flex items-center gap-2 font-bold cursor-pointer p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
                  <ShieldCheck className="w-4 h-4" />
                  <input
                    type="checkbox"
                    checked={testDryRun}
                    onChange={(e) => setTestDryRun(e.target.checked)}
                  />
                  Simulação segura (Dry-Run — apenas mostra como o agente responderia, sem publicar no Instagram)
                </label>
              </div>
            ) : testingAgent.agent_type === 'kommo_analyzer' ? (
              <div className="text-xs space-y-3">
                <div className="space-y-1.5">
                  <label className="font-bold block">ID do Talk do Kommo (opcional — deixe em branco para analisar conversas pendentes)</label>
                  <input
                    value={testInput}
                    onChange={(e) => setTestInput(e.target.value)}
                    placeholder="Ex.: 453"
                    className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-bold block">Contexto / Nota para a IA (opcional — use para corrigir pontos cegos do Kommo ou informar origem)</label>
                  <textarea
                    rows={3}
                    value={testOperatorNote}
                    onChange={(e) => setTestOperatorNote(e.target.value)}
                    placeholder="Ex.: Vi no WhatsApp Web que o cliente pediu orçamento do scanner EAATA 90, veio por indicação da Oficina X e já fechamos por ligação."
                    className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                  />
                </div>
              </div>
            ) : (
              <div className="text-xs space-y-2">
                <label className="font-bold block">Comando / Pergunta para {testingAgent.name}</label>
                <textarea
                  rows={4}
                  value={testInput}
                  onChange={(e) => setTestInput(e.target.value)}
                  placeholder={`Digite a tarefa para ${testingAgent.name}...`}
                  className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                />
              </div>
            )}

            <button
              type="button"
              disabled={testRunning}
              onClick={handleRunTest}
              className="w-full py-2.5 rounded-xl font-black text-xs bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {testRunning ? 'Executando com cadeia Gemini...' : 'Executar Agora'}
            </button>

            {testOutput && (
              <div className="pt-2">
                <AgentResultView
                  agentType={testingAgent.agent_type}
                  output={testOutput}
                  isDark={isDark}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
