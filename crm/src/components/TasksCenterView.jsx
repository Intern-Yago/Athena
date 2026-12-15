import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import {
  CheckCircle2, Clock, AlertTriangle, Sparkles, MessageSquare,
  Copy, ArrowRightLeft, RefreshCw, BookOpen, Send, Calendar, ShoppingBag, Plus, Users
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import CrossSellHint from './CrossSellHint';
import CrmSettingsPanel from './CrmSettingsPanel';

const BRL = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function extractMissingVars(text) {
  const str = String(text || '');
  const found = new Set();
  for (const m of str.matchAll(/\{\{([a-z0-9_]+)\}\}|\[([a-z0-9_]+)\]/gi)) {
    found.add((m[1] || m[2]).toLowerCase());
  }
  return [...found];
}

export default function TasksCenterView() {
  const { API_BASE_URL, getAuthHeaders, user } = useAuth();
  const { isDark } = useTheme();
  const isHenrique = String(user?.email || '').toLowerCase().includes('henrique') || String(user?.name || '').toLowerCase().includes('henrique');
  const isManager = ['admin', 'gestor'].includes(String(user?.role || '').toLowerCase()) || isHenrique;
  const isTech = String(user?.role || '').toLowerCase() === 'tecnico';
  const canConfigure = ['admin', 'gestor'].includes(String(user?.role || '').toLowerCase());

  const [activeTab, setActiveTab] = useState(() => (String(user?.role || '').toLowerCase() === 'tecnico' ? 'assistencia' : 'tasks')); // 'tasks' | 'assistencia' | 'scripts'
  const [summary, setSummary] = useState({ pendentes: 0, aguardandoResposta: 0, filaAtiva: 0, atrasadas: 0, p0Abertas: 0, concluidasHoje: 0, concluidasTotal: 0 });
  const [tasks, setTasks] = useState([]);
  const [teamUsers, setTeamUsers] = useState([]);
  const [assignedFilter, setAssignedFilter] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('athena_crm_tasks_preset') || '{}').assignedTo || 'all'; } catch (_) { return 'all'; }
  });
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTaskForm, setNewTaskForm] = useState({ title: '', description: '', assigned_to: 'admathenas2026@gmail.com', priority: 'P1', due_date: new Date().toISOString().slice(0, 10) });
  const [scripts, setScripts] = useState([]);
  const [handoffs, setHandoffs] = useState([]);
  const [assistVisits, setAssistVisits] = useState([]);
  const [sectorTickets, setSectorTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [runningJob, setRunningJob] = useState(null);
  const [banner, setBanner] = useState(null);

  // Filtro vindo da página inicial (indicadores, alertas e Minha rotina): lido uma vez e descartado
  const [tasksPreset] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('athena_crm_tasks_preset') || '{}') || {}; } catch (_) { return {}; }
  });
  // Descarta depois de montar (no modo de desenvolvimento o React chama o inicializador duas vezes)
  useEffect(() => { sessionStorage.removeItem('athena_crm_tasks_preset'); }, []);
  const [statusFilter, setStatusFilter] = useState(() => (
    tasksPreset.statusFilter === 'pendente' ? 'fila_ativa' : (tasksPreset.statusFilter || 'fila_ativa')
  ));
  const [dueFilter, setDueFilter] = useState(tasksPreset.dueFilter || 'all');
  const [campaignFilter, setCampaignFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchText.trim()), 350);
    return () => clearTimeout(t);
  }, [searchText]);
  const [priorityFilter, setPriorityFilter] = useState(tasksPreset.priorityFilter || 'all');
  const [categoryFilter, setCategoryFilter] = useState(tasksPreset.categoryFilter || 'all');
  const [scriptCategoryTab, setScriptCategoryTab] = useState('all');

  // Split View state
  const [selectedTaskId, setSelectedTaskId] = useState(tasksPreset.taskId || null);
  const [editableScript, setEditableScript] = useState('');
  const [customerOrders, setCustomerOrders] = useState(null);
  const [taskHistory, setTaskHistory] = useState([]);
  const [selectedOrderModal, setSelectedOrderModal] = useState(null);
  const [loadingOrderItems, setLoadingOrderItems] = useState(false);
  const [omieLinkInput, setOmieLinkInput] = useState('');
  const [linkingOmie, setLinkingOmie] = useState(false);
  const [historyAccordionOpen, setHistoryAccordionOpen] = useState(false);
  const [ordersAccordionOpen, setOrdersAccordionOpen] = useState(false);
  const [historyRefreshTick, setHistoryRefreshTick] = useState(0);

  const [handoffTask, setHandoffTask] = useState(null);
  const [handoffFunnel, setHandoffFunnel] = useState('fun_comercial_dist');
  const [handoffSaleMode, setHandoffSaleMode] = useState('distribuicao');
  const [handoffSupplier, setHandoffSupplier] = useState('EAATA');
  const [handoffFunnels, setHandoffFunnels] = useState([]);
  // Funis de destino reais: tira os arquivados e os automáticos (Pós-vendas e Reconecta são alimentados pelo sistema)
  useEffect(() => {
    if (!handoffTask) return;
    fetch(`${API_BASE_URL}/crm/funnels`, { headers: getAuthHeaders() })
      .then((r) => r.json())
      .then((j) => {
        const auto = new Set(['fun_pos_vendas', 'fun_reconecta']);
        const list = (j.data || []).filter((f) => !f.is_archived && !auto.has(f.id) && f.id !== 'fun_comercial_rep');
        const rank = (f) => (f.id === 'fun_comercial_dist' ? 0 : f.id === 'fun_assistencia' ? 1 : 2);
        list.sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)));
        setHandoffFunnels(list);
      })
      .catch(() => setHandoffFunnels([]));
  }, [handoffTask, API_BASE_URL, getAuthHeaders]);
  const [handoffProduct, setHandoffProduct] = useState('');
  const [handoffNotes, setHandoffNotes] = useState('');
  const [handoffQty, setHandoffQty] = useState('1');
  const [handoffDate, setHandoffDate] = useState('');
  const [handoffBudget, setHandoffBudget] = useState('');

  // Plano Diretor: conclusão estruturada, pendências e ciclo de entrega/instalação
  const completeDialogRef = useRef(null);
  const completeTitleId = useId();
  const scriptTextareaId = useId();
  const scriptHintId = useId();
  const resultSelectId = useId();
  const resultNotesId = useId();
  const [completingTask, setCompletingTask] = useState(null);
  const [completeResultType, setCompleteResultType] = useState('respondeu');
  const [completeNotes, setCompleteNotes] = useState('');
  const [completeNextAction, setCompleteNextAction] = useState('');
  const [completeNextDate, setCompleteNextDate] = useState('');
  const [openIssues, setOpenIssues] = useState([]);
  const [resolvingIssueId, setResolvingIssueId] = useState(null);
  const [issueResolutionText, setIssueResolutionText] = useState('');
  const [orderLifecycleForm, setOrderLifecycleForm] = useState({ delivery_date: '', installation_date: '', needs_installation: false, status: 'valido' });
  const [savingLifecycle, setSavingLifecycle] = useState(false);
  const editScriptDialogRef = useRef(null);
  const editScriptTitleId = useId();
  const [editingScript, setEditingScript] = useState(null);
  const [savingScript, setSavingScript] = useState(false);

  const showBanner = (msg, type = 'success') => {
    setBanner({ msg, type });
    setTimeout(() => setBanner(null), 5000);
  };

  const loadAll = useCallback(async (attempt = 0) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (priorityFilter !== 'all') params.append('priority', priorityFilter);
      if (categoryFilter !== 'all') params.append('category', categoryFilter);
      if (dueFilter !== 'all') params.append('due', dueFilter);
      if (campaignFilter !== 'all') params.append('campaign', campaignFilter);
      if (searchQuery) params.append('search', searchQuery);
      if (isManager && assignedFilter !== 'all') params.append('assignedTo', assignedFilter);

      const sumParams = new URLSearchParams();
      if (isManager && assignedFilter !== 'all') sumParams.append('assignedTo', assignedFilter);

      const reqs = [
        fetch(`${API_BASE_URL}/crm/tasks/summary?${sumParams.toString()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/tasks?${params.toString()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/scripts`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/handoffs`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/subscriptions?status=active`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/sector-tickets?sector=assistencia_montagem&status=open`, { headers: getAuthHeaders() }),
      ];
      if (isManager) {
        reqs.push(fetch(`${API_BASE_URL}/crm/team`, { headers: getAuthHeaders() }));
      }
      const responses = await Promise.all(reqs);
      const jsons = await Promise.all(responses.map((r) => r.json().catch(() => ({}))));
      const [sumJ, tskJ, scrJ, hndJ, subJ, secJ, usrJ] = jsons;
      // Limite de requisições (429): tentar de novo só piora; avisa e espera.
      if (responses.some((r) => r.status === 429)) {
        showBanner('O servidor pediu uma pausa (muitas requisições em pouco tempo). Aguarde um minuto e recarregue.', 'error');
      }
      // Servidor fora do ar ou reiniciando (deploy): não mostra zeros em silêncio — tenta de novo e avisa.
      else if (!sumJ?.success || !tskJ?.success) {
        if (attempt < 3) {
          setTimeout(() => loadAll(attempt + 1), 3000 * (attempt + 1));
          return;
        }
        showBanner('Não consegui carregar as tarefas (servidor fora do ar ou reiniciando). Recarregue a página em instantes.', 'error');
      }
      if (sumJ?.success) setSummary(sumJ.data);
      if (tskJ?.success) {
        const list = tskJ.data || [];
        setTasks(list);
        setSelectedTaskId((prev) => (list.some((t) => t.id === prev) ? prev : (list[0]?.id || null)));
      }
      if (scrJ?.success) setScripts(scrJ.data || []);
      if (hndJ?.success) setHandoffs(hndJ.data || []);
      if (subJ?.success && Array.isArray(subJ.data)) {
        const sorted = [...subJ.data].sort((a, b) =>
          String(a.next_visit_date || '9999').localeCompare(String(b.next_visit_date || '9999'))
        );
        setAssistVisits(sorted);
      }
      if (secJ?.success && Array.isArray(secJ.data)) setSectorTickets(secJ.data);
      if (usrJ?.success && Array.isArray(usrJ.data)) setTeamUsers(usrJ.data);
    } catch (err) {
      if (attempt < 3) { setTimeout(() => loadAll(attempt + 1), 3000 * (attempt + 1)); return; }
      showBanner('Erro ao carregar Central de Tarefas: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [API_BASE_URL, getAuthHeaders, statusFilter, priorityFilter, categoryFilter, dueFilter, campaignFilter, searchQuery, assignedFilter, isManager]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) || null;

  useEffect(() => {
    if (!selectedTask) {
      setEditableScript('');
      setCustomerOrders(null);
      return;
    }
    setEditableScript(selectedTask.rendered_script || selectedTask.next_action || '');
    setCustomerOrders(null);
    setTaskHistory([]);
    setOpenIssues([]);
    if (selectedTask.customer_id) {
      fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(selectedTask.customer_id)}/orders`, {
        headers: getAuthHeaders(),
      })
        .then((r) => r.json())
        .then((j) => {
          if (j.success && j.data) {
            setCustomerOrders(j.data);
            const linked = (j.data.orders || []).find((o) => o.id === selectedTask.order_id) || (j.data.orders || [])[0];
            if (linked) {
              setOrderLifecycleForm({
                delivery_date: linked.delivery_date ? String(linked.delivery_date).slice(0, 10) : '',
                installation_date: linked.installation_date ? String(linked.installation_date).slice(0, 10) : '',
                needs_installation: Boolean(linked.needs_installation),
                status: linked.status || 'valido',
              });
            }
          }
        })
        .catch(() => {});
      fetch(`${API_BASE_URL}/crm/customers/${encodeURIComponent(selectedTask.customer_id)}/issues`, {
        headers: getAuthHeaders(),
      })
        .then((r) => r.json())
        .then((j) => {
          if (j.success && Array.isArray(j.data)) setOpenIssues(j.data);
        })
        .catch(() => {});
    }
    fetch(`${API_BASE_URL}/crm/tasks/${encodeURIComponent(selectedTask.id)}/history`, {
      headers: getAuthHeaders(),
    })
      .then((r) => r.json())
      .then((j) => {
        if (j.success && Array.isArray(j.data)) setTaskHistory(j.data);
      })
      .catch(() => {});
  }, [selectedTask?.id, historyRefreshTick, API_BASE_URL, getAuthHeaders]);

  const handleGenerate = async (endpoint, label) => {
    setRunningJob(endpoint);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${endpoint}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Falha ao gerar fila');
      showBanner(`${label}: ${json.data?.created || 0} nova(s) tarefa(s) gerada(s).`);
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      setRunningJob(null);
    }
  };

  const openCompleteModal = (task) => {
    const missing = extractMissingVars(editableScript);
    if (task.channel === 'whatsapp' && editableScript.trim() && missing.length > 0) {
      showBanner(`Preencha as variáveis pendentes no roteiro antes de concluir: ${missing.map((v) => `{{${v}}}`).join(', ')}`, 'error');
      return;
    }
    setCompletingTask(task);
    setCompleteResultType(task.channel === 'interno' ? 'respondeu' : 'respondeu');
    setCompleteNotes('');
    if (completeDialogRef.current && !completeDialogRef.current.open) {
      completeDialogRef.current.showModal();
    }
  };

  const closeCompleteModal = () => {
    if (completeDialogRef.current?.open) {
      completeDialogRef.current.returnValue = '';
      completeDialogRef.current.close();
    }
    setCompletingTask(null);
    setCompleteNextAction('');
    setCompleteNextDate('');
  };

  const handleConfirmCompleteTask = async (e) => {
    e.preventDefault();
    if (!completingTask) return;
    if (completeResultType === 'pendencia' && !completeNotes.trim()) {
      showBanner('Descreva o problema/reclamação para abrir a pendência.', 'error');
      return;
    }
    const labels = {
      respondeu: 'Cliente respondeu',
      satisfeito: 'Cliente satisfeito',
      sem_resposta: 'Sem resposta',
      sem_interesse: 'Sem interesse',
      pendencia: 'Pendência aberta',
      necessidade: 'Nova necessidade / oportunidade',
      recusou_contato: 'Recusou contato',
    };
    const outcomeSummary = completeNotes.trim()
      ? `${labels[completeResultType] || completeResultType}: ${completeNotes.trim()}`
      : (labels[completeResultType] || completeResultType);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${completingTask.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          status: 'concluida',
          result_type: completeResultType,
          outcome: outcomeSummary,
          next_action: completeNextAction.trim() || undefined,
          follow_up_date: completeNextDate || undefined,
          script_sent: completingTask.channel === 'whatsapp' ? editableScript : undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      const finishedTask = completingTask;
      const chosenResult = completeResultType;
      closeCompleteModal();
      showBanner('Tarefa concluída com resultado registrado!');
      if (chosenResult === 'necessidade') {
        setHandoffTask(finishedTask);
        setHandoffNotes(completeNotes.trim());
      }
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const handleResolveIssue = async (issueId) => {
    if (!issueResolutionText.trim()) {
      showBanner('Descreva como a pendência foi resolvida.', 'error');
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/crm/issues/${encodeURIComponent(issueId)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ resolution: issueResolutionText.trim() }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.error);
      setResolvingIssueId(null);
      setIssueResolutionText('');
      showBanner('Pendência resolvida! Tarefa de retorno (+2 dias) agendada automaticamente.');
      setHistoryRefreshTick((n) => n + 1);
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const handleSaveOrderLifecycle = async (orderId, patch) => {
    if (!orderId) return;
    setSavingLifecycle(true);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/orders/${encodeURIComponent(orderId)}/lifecycle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(patch),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.error);
      if (selectedOrderModal && selectedOrderModal.id === orderId) {
        setSelectedOrderModal((prev) => (prev ? { ...prev, ...j.data } : prev));
      }
      showBanner('Dados de entrega/status do pedido atualizados e régua recalculada!');
      setHistoryRefreshTick((n) => n + 1);
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      setSavingLifecycle(false);
    }
  };

  const handlePostponeTask = async (task, days = 3) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const due_date = d.toISOString().slice(0, 10);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ due_date, outcome: `Adiada +${days} dias` }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      showBanner(`Tarefa adiada para ${due_date}.`);
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const handleSubmitHandoff = async (e) => {
    e.preventDefault();
    if (!handoffTask || !handoffProduct.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/handoffs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          customer_id: handoffTask.customer_id,
          task_id: handoffTask.id,
          funnel_id: handoffFunnel,
          ...(handoffFunnel === 'fun_comercial_dist'
            ? { sale_mode: handoffSaleMode, supplier: handoffSaleMode === 'representacao' ? handoffSupplier : 'Athena' }
            : {}),
          desired_product: handoffProduct.trim(),
          priority: handoffTask.priority || 'P1',
          quantity: handoffQty,
          expected_date: handoffDate || null,
          estimated_value: handoffBudget === '' ? null : Number(String(handoffBudget).replace(/\./g, '').replace(',', '.')),
          context: handoffNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      showBanner(`Necessidade registrada: oportunidade criada no funil e tarefa enviada para ${json.data?.assigned_name || 'a gestora'}.`);
      setHandoffTask(null);
      setHandoffProduct('');
      setHandoffNotes('');
      setHandoffQty('1');
      setHandoffDate('');
      setHandoffBudget('');
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const openOrderModalWithOmieSync = async (order) => {
    setSelectedOrderModal(order);
    if (Array.isArray(order.items) && order.items.length > 0) return;
    setLoadingOrderItems(true);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/orders/${encodeURIComponent(order.id)}/items`, {
        headers: getAuthHeaders(),
      });
      const j = await res.json();
      if (j.success && j.data) {
        setSelectedOrderModal((prev) =>
          prev && prev.id === order.id
            ? { ...prev, items: j.data.items || [], omieSyncSource: j.data.source, external_id: prev.external_id || j.data.omieOrderNumber }
            : prev
        );
      }
    } catch (_) {
    } finally {
      setLoadingOrderItems(false);
    }
  };

  const openWhatsApp = (phone, text) => {
    const digits = String(phone || '').replace(/\D/g, '');
    const full = digits.startsWith('55') ? digits : `55${digits}`;
    window.open(`https://wa.me/${full}?text=${encodeURIComponent(text || '')}`, '_blank', 'noopener,noreferrer');
  };

  const cardBg = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const handleReassignTask = async (task, targetEmail, targetName) => {
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          assigned_to: targetEmail,
          assigned_name: targetName || targetEmail,
          outcome: `Reatribuída para ${targetName || targetEmail}`,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      showBanner(`Tarefa atribuída para ${targetName || targetEmail}!`);
      setHistoryRefreshTick((n) => n + 1);
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (!newTaskForm.title.trim()) return;
    const ownerObj = teamUsers.find((u) => (u.email || '').toLowerCase() === newTaskForm.assigned_to.toLowerCase());
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          ...newTaskForm,
          assigned_name: ownerObj?.name || newTaskForm.assigned_to,
        }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.error || 'Erro ao criar tarefa');
      showBanner('Tarefa / mensagem enviada para o subordinado!');
      setNewTaskOpen(false);
      setNewTaskForm({ title: '', description: '', assigned_to: newTaskForm.assigned_to, priority: 'P1', due_date: new Date().toISOString().slice(0, 10) });
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
    <div className="p-4 sm:p-6 max-w-[1600px] mx-auto space-y-4 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-amber-500" />
            Central de tarefas
          </h1>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Acompanhamento de pós-venda, reativação de carteira e visitas preventivas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isManager && (
            <button
              type="button"
              onClick={() => setNewTaskOpen(true)}
              className="px-3 py-2 rounded-xl text-xs font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Nova Tarefa / Mensagem
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div className={`px-4 py-2.5 rounded-xl text-xs font-bold border ${
          banner.type === 'error'
            ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
        }`}>
          {banner.msg}
        </div>
      )}

      {/* KPIs em faixa contínua (Hallmark / Impeccable) */}
      <div className={`rounded-xl border overflow-hidden ${cardBg}`}>
        <div className={`grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x ${isDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
          <div className="px-4 py-3">
            <p className={`text-xs font-medium ${muted}`}>Pendentes</p>
            <p className="text-xl font-semibold tabular-nums mt-0.5">{summary.pendentes}</p>
          </div>
          <div className="px-4 py-3">
            <p className={`text-xs font-medium ${summary.p0Abertas > 0 ? 'text-rose-400' : muted}`}>Prioridade P0</p>
            <p className={`text-xl font-semibold tabular-nums mt-0.5 ${summary.p0Abertas > 0 ? 'text-rose-400' : ''}`}>{summary.p0Abertas}</p>
          </div>
          <div className="px-4 py-3">
            <p className={`text-xs font-medium ${summary.atrasadas > 0 ? 'text-amber-400' : muted}`}>Atrasadas</p>
            <p className={`text-xl font-semibold tabular-nums mt-0.5 ${summary.atrasadas > 0 ? 'text-amber-400' : ''}`}>{summary.atrasadas}</p>
          </div>
          <div className="px-4 py-3">
            <p className={`text-xs font-medium ${muted}`}>Concluídas hoje</p>
            <p className="text-xl font-semibold tabular-nums text-emerald-400 mt-0.5">{summary.concluidasHoje}</p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800/60 pb-2">
        {[
          { id: 'tasks', label: `Pós-Venda & Reconecta (${tasks.length})`, show: !isTech },
          { id: 'assistencia', label: `Assistência & Montagem (${sectorTickets.length + assistVisits.length})`, show: isManager || isTech },
          { id: 'scripts', label: `Roteiros Prontos (${scripts.length})`, show: !isTech },
          { id: 'settings', label: 'Configurações', show: canConfigure },
        ].filter((tab) => tab.show).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
              activeTab === tab.id
                ? 'bg-amber-500 text-slate-950'
                : isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB: SPLIT VIEW TASKS */}
      {activeTab === 'tasks' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="fila_ativa">Fila ativa ({summary.filaAtiva ?? ((summary.pendentes || 0) + (summary.aguardandoResposta || 0))})</option>
              <option value="pendente">Só pendentes / não enviadas ({summary.pendentes || 0})</option>
              <option value="aguardando_resposta">Enviadas / aguardando resposta ({summary.aguardandoResposta || 0})</option>
              <option value="concluida">Concluídas ({summary.concluidasTotal || 0})</option>
              <option value="all">Todos os status</option>
            </select>
            {isManager && (
              <select
                value={assignedFilter}
                onChange={(e) => setAssignedFilter(e.target.value)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
              >
                <option value="all">Todos os colaboradores</option>
                {user?.email && (
                  <option value={user.email}>Minhas tarefas ({user.name || user.email})</option>
                )}
                <option value="admathenas2026@gmail.com">Nathália (Pós-Venda)</option>
                {teamUsers
                  .filter((u) => u.email && u.email.toLowerCase() !== 'admathenas2026@gmail.com' && u.email.toLowerCase() !== String(user?.email || '').toLowerCase())
                  .map((u) => (
                    <option key={u.id || u.email} value={u.email}>
                      {u.name || u.email} ({u.role})
                    </option>
                  ))}
              </select>
            )}
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="all">Todas prioridades</option>
              <option value="P0">P0 (Crítico)</option>
              <option value="P1">P1 (Alto)</option>
              <option value="P2">P2 (Médio)</option>
              <option value="P3">P3</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="all">Todos os tipos</option>
              <option value="reconecta">Operação Reconecta</option>
              <option value="regua">Régua 24h–365d</option>
              <option value="comercial">Comercial / oportunidades</option>
              <option value="contato">Só contato com cliente</option>
              <option value="interno">Só acompanhamento interno</option>
            </select>
            <select
              value={dueFilter}
              onChange={(e) => setDueFilter(e.target.value)}
              aria-label="Vencimento"
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="all">Qualquer vencimento</option>
              <option value="atrasadas">Atrasadas</option>
              <option value="ate_hoje">Até hoje (atrasadas e de hoje)</option>
              <option value="hoje">Vencem hoje</option>
              <option value="semana">Próximos 7 dias</option>
              <option value="futuras">Futuras</option>
            </select>
            <select
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
              aria-label="Campanha"
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="all">Todas as campanhas</option>
              <option value="Operação Reconecta">Operação Reconecta</option>
              <option value="Regua 24h-365d">Régua pós-venda</option>
              <option value="Handoff pós-venda">Handoff pós-venda</option>
              <option value="Tratativa de Pendência">Tratativa de pendência</option>
              <option value="Retorno Pós-Pendência">Retorno pós-pendência</option>
            </select>
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar cliente ou telefone"
              aria-label="Buscar cliente"
              className={`px-3 py-1.5 rounded-xl text-xs border min-w-[12rem] ${cardBg}`}
            />
          </div>

          {tasks.length === 0 ? (
            <div className={`p-8 rounded-2xl border text-center ${cardBg}`}>
              <p className={`text-sm font-bold ${muted}`}>
                Nenhuma tarefa neste filtro. A fila da Reconecta e a régua pós-venda são geradas automaticamente todo dia útil; troque o filtro para ver as demais.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Coluna Esquerda: Fila compacta */}
              <div className={`lg:col-span-5 rounded-2xl border overflow-hidden divide-y ${isDark ? 'border-slate-800 divide-slate-800/60 bg-slate-900' : 'border-slate-200 divide-slate-200 bg-white'} max-h-[68vh] overflow-y-auto`}>
                {tasks.map((t) => {
                  const isSelected = t.id === selectedTask?.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTaskId(t.id)}
                      className={`w-full text-left px-4 py-3 transition cursor-pointer ${
                        isSelected
                          ? isDark ? 'bg-amber-500/10 border-l-2 border-l-amber-500' : 'bg-amber-50 border-l-2 border-l-amber-500'
                          : isDark ? 'hover:bg-slate-800/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                            t.priority === 'P0' ? 'bg-rose-500/20 text-rose-400'
                              : t.priority === 'P1' ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-sky-500/20 text-sky-400'
                          }`}>
                            {t.priority}
                          </span>
                          {t.abc_class && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-400">
                              Curva {t.abc_class}
                            </span>
                          )}
                          {t.status === 'aguardando_resposta' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-400">
                              Enviada · Aguardando
                            </span>
                          )}
                        </div>
                        <span className={`text-[10px] font-bold tabular-nums ${muted}`}>
                          {String(t.due_date || '').slice(0, 10)}
                        </span>
                      </div>
                      <p className="font-bold text-xs mt-1 truncate">{t.customer_name || t.title}</p>
                      <p className={`text-[11px] truncate ${muted}`}>{t.title}</p>
                      <p className="text-[10px] text-sky-400 font-semibold mt-0.5 truncate">
                        {t.assigned_to ? (
                          <>Resp.: {t.assigned_name || t.assigned_to}</>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold">
                            Disponível (Livre p/ pegar)
                          </span>
                        )}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Coluna Direita: Workspace de Execução */}
              <div className={`lg:col-span-7 p-5 rounded-2xl border space-y-4 min-h-[600px] lg:sticky lg:top-4 ${cardBg}`}>
                {selectedTask ? (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                            selectedTask.priority === 'P0' ? 'bg-rose-500/20 text-rose-400'
                              : selectedTask.priority === 'P1' ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-sky-500/20 text-sky-400'
                          }`}>
                            {selectedTask.priority}
                          </span>
                          {selectedTask.abc_class && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-400">
                              Curva {selectedTask.abc_class} · RFV {selectedTask.rfv_code || '—'}
                            </span>
                          )}
                          {selectedTask.status === 'aguardando_resposta' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-400">
                              Mensagem enviada · Aguardando resposta
                            </span>
                          )}
                          {selectedTask.order_product_summary && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-400 truncate max-w-[260px]">
                              Item: {selectedTask.order_product_summary}
                            </span>
                          )}
                          <span className={`text-[11px] font-bold ${muted}`}>
                            {selectedTask.rfv_r_days != null ? `${selectedTask.rfv_r_days}d sem compra` : ''}
                          </span>
                        </div>
                        <h2 className="text-base font-black mt-1.5">{selectedTask.customer_name || selectedTask.title}</h2>
                        <p className={`text-xs ${muted}`}>
                          {selectedTask.customer_phone || 'Sem telefone'} {selectedTask.customer_city ? `· ${selectedTask.customer_city}/${selectedTask.customer_state || ''}` : ''}
                        </p>
                        <div className="flex items-center gap-2 mt-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${selectedTask.assigned_to ? 'bg-sky-500/15 text-sky-400' : 'bg-amber-500/20 text-amber-400'}`}>
                            Responsável: {selectedTask.assigned_name || selectedTask.assigned_to || 'Livre (Aguardando técnico)'}
                          </span>
                          {!selectedTask.assigned_to && user?.email && (
                            <button
                              type="button"
                              onClick={() => handleReassignTask(selectedTask, user.email, user.name || user.email)}
                              className="px-2.5 py-1 rounded-md text-[10px] font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm cursor-pointer transition"
                            >
                              Pegar visita p/ mim
                            </button>
                          )}
                          {isManager && (
                            <select
                              value={selectedTask.assigned_to || ''}
                              onChange={(e) => {
                                const email = e.target.value;
                                if (!email) return;
                                if (email === '__OPEN__') {
                                  handleReassignTask(selectedTask, null, null);
                                  return;
                                }
                                const isMe = user?.email && email.toLowerCase() === user.email.toLowerCase();
                                const found = teamUsers.find((u) => (u.email || '').toLowerCase() === email.toLowerCase());
                                const name = isMe ? (user.name || user.email) : (found?.name || (email === 'admathenas2026@gmail.com' ? 'Nathália (Pós-Venda)' : email));
                                handleReassignTask(selectedTask, email, name);
                              }}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border outline-none cursor-pointer ${cardBg}`}
                              title="Reatribuir responsável"
                            >
                              <option value="">Reatribuir para...</option>
                              <option value="__OPEN__">Deixar livre (Pool de técnicos)</option>
                              {user?.email && <option value={user.email}>Eu mesmo ({user.name || user.email})</option>}
                              <option value="admathenas2026@gmail.com">Nathália (Pós-Venda)</option>
                              {teamUsers
                                .filter((u) => u.email && u.email.toLowerCase() !== 'admathenas2026@gmail.com' && u.email.toLowerCase() !== String(user?.email || '').toLowerCase())
                                .map((u) => (
                                  <option key={u.id || u.email} value={u.email}>{u.name || u.email}</option>
                                ))}
                            </select>
                          )}
                        </div>
                      </div>
                      {customerOrders && (() => {
                        const ordersArr = customerOrders.orders || [];
                        const totalVal = customerOrders.summary?.totalSpent ?? customerOrders.totalSpent ?? ordersArr.reduce((acc, o) => acc + Number(o.net_amount || 0), 0);
                        const totalCnt = customerOrders.summary?.totalOrders ?? customerOrders.totalOrders ?? ordersArr.length;
                        return (
                          <div className="text-right shrink-0">
                            <p className="text-[10px] font-bold uppercase text-slate-500">Total Histórico</p>
                            <p className="text-sm font-black tabular-nums text-emerald-400">{BRL(totalVal)}</p>
                            <p className="text-[10px] text-slate-400 tabular-nums">{totalCnt} pedido(s)</p>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Alerta de Pendência Aberta (bloqueia ofertas até resolução + agenda retorno +2d) */}
                    {openIssues.length > 0 && (
                      <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 space-y-2">
                        <p className="text-xs font-black text-rose-400 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Cliente com {openIssues.length} pendência(s) aberta(s) — ofertas comerciais suspensas até resolução!
                        </p>
                        {openIssues.map((iss) => (
                          <div key={iss.id} className="text-xs space-y-1.5 pt-1 border-t border-rose-500/20">
                            <p className="font-semibold">{iss.summary}</p>
                            {resolvingIssueId === iss.id ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  value={issueResolutionText}
                                  onChange={(e) => setIssueResolutionText(e.target.value)}
                                  placeholder="Descreva a solução aplicada..."
                                  aria-label="Descrição da resolução da pendência"
                                  className={`flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg text-xs border ${cardBg}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleResolveIssue(iss.id)}
                                  className="px-3 py-1.5 rounded-lg text-xs font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                                >
                                  Confirmar Resolução (+2d retorno)
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => { setResolvingIssueId(iss.id); setIssueResolutionText(''); }}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 cursor-pointer"
                              >
                                Resolver Pendência
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Guia Rápido de Orientação Operacional da Etapa */}
                    {selectedTask.operational_guidance && (
                      <div className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                        isDark ? 'bg-sky-500/10 border-sky-500/25 text-sky-200' : 'bg-sky-50 border-sky-200 text-sky-900'
                      }`}>
                        <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <span className="font-black uppercase text-[10px] tracking-wider block text-sky-400">
                            Orientação da Etapa
                          </span>
                          <span>{selectedTask.operational_guidance}</span>
                        </div>
                      </div>
                    )}

                    {/* Atalho direto para informar Entrega / Instalação quando a tarefa for confirmar_entrega ou vinculada a pedido */}
                    {(selectedTask.task_type === 'confirmar_entrega' || selectedTask.order_id) && (
                      <div className={`p-3 rounded-xl border space-y-2 ${isDark ? 'bg-slate-950/70 border-amber-500/30' : 'bg-amber-50/60 border-amber-300'}`}>
                        <p className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                          Confirmação de Entrega / Instalação do Pedido (destrava passos pós-entrega)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          <label className="space-y-1 block">
                            <span className={`text-[10px] font-bold ${muted}`}>Data Real de Entrega</span>
                            <input
                              type="date"
                              value={orderLifecycleForm.delivery_date}
                              onChange={(e) => setOrderLifecycleForm({ ...orderLifecycleForm, delivery_date: e.target.value })}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs ${cardBg}`}
                            />
                          </label>
                          <label className="space-y-1 block">
                            <span className={`text-[10px] font-bold ${muted}`}>Data de Instalação (concluída)</span>
                            <input
                              type="date"
                              value={orderLifecycleForm.installation_date}
                              onChange={(e) => setOrderLifecycleForm({ ...orderLifecycleForm, installation_date: e.target.value })}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs ${cardBg}`}
                            />
                          </label>
                          <div className="flex items-end">
                            <button
                              type="button"
                              disabled={savingLifecycle || !(selectedTask.order_id || customerOrders?.orders?.[0]?.id)}
                              onClick={() => handleSaveOrderLifecycle(selectedTask.order_id || customerOrders?.orders?.[0]?.id, {
                                delivery_date: orderLifecycleForm.delivery_date || null,
                                installation_date: orderLifecycleForm.installation_date || null,
                                needs_installation: Boolean(orderLifecycleForm.needs_installation),
                              })}
                              className="w-full px-3 py-1.5 rounded-lg text-xs font-black bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-50"
                            >
                              {savingLifecycle ? 'Salvando...' : 'Salvar Datas / Montagem'}
                            </button>
                          </div>
                        </div>
                        {!orderLifecycleForm.installation_date && (
                          <label className="flex items-center gap-2 pt-1 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(orderLifecycleForm.needs_installation)}
                              onChange={(e) => setOrderLifecycleForm({ ...orderLifecycleForm, needs_installation: e.target.checked })}
                              className="h-3.5 w-3.5 accent-amber-500"
                            />
                            <span>
                              <strong>Aguardando instalação / montagem</strong> (envia chamado automático p/ Setor Assistência &amp; Montagem — Henrique)
                            </span>
                          </label>
                        )}
                      </div>
                    )}

                    {/* Roteiro Editável com Trava de Variáveis Pendentes */}
                    {(() => {
                      const missingVars = extractMissingVars(editableScript);
                      return (
                        <div className="space-y-1.5">
                          <label htmlFor={scriptTextareaId} className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <MessageSquare className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                            Roteiro WhatsApp (editável antes do envio)
                          </label>
                          {missingVars.length > 0 && (
                            <p id={scriptHintId} className="text-[11px] font-bold text-amber-400">
                              Atenção: preencha {missingVars.map((v) => `{{${v}}}`).join(', ')} no texto abaixo antes de enviar no WhatsApp.
                            </p>
                          )}
                          <textarea
                            id={scriptTextareaId}
                            rows={5}
                            value={editableScript}
                            aria-invalid={missingVars.length > 0 ? 'true' : undefined}
                            aria-describedby={missingVars.length > 0 ? scriptHintId : undefined}
                            onChange={(e) => setEditableScript(e.target.value)}
                            className={`w-full p-3 rounded-xl text-xs leading-relaxed border outline-none ${
                              missingVars.length > 0
                                ? 'border-amber-500/70 bg-amber-500/5'
                                : isDark ? 'bg-slate-950 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'
                            }`}
                          />
                        </div>
                      );
                    })()}

                    {/* Ações */}
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedTask.customer_phone && (
                        <button
                          type="button"
                          onClick={() => {
                            const missing = extractMissingVars(editableScript);
                            if (missing.length > 0) {
                              showBanner(`Substitua ${missing.map((v) => `{{${v}}}`).join(', ')} no roteiro antes de abrir o WhatsApp.`, 'error');
                              return;
                            }
                            openWhatsApp(selectedTask.customer_phone, editableScript);
                            if (selectedTask.status === 'pendente') {
                              fetch(`${API_BASE_URL}/crm/tasks/${selectedTask.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                                body: JSON.stringify({ status: 'aguardando_resposta', script_sent: editableScript }),
                              }).then(() => loadAll()).catch(() => {});
                            }
                          }}
                          className="px-3.5 py-2 rounded-xl text-xs font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 flex items-center gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" /> Abrir WhatsApp
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(editableScript);
                          showBanner('Roteiro copiado!');
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border ${cardBg} hover:border-amber-500/40 flex items-center gap-1.5 cursor-pointer`}
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" /> Copiar
                      </button>
                      {selectedTask.status !== 'concluida' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openCompleteModal(selectedTask)}
                            className="px-3.5 py-2 rounded-xl text-xs font-black bg-amber-500 text-slate-950 hover:bg-amber-400 flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Concluir c/ Resultado
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePostponeTask(selectedTask, 3)}
                            className={`px-3 py-2 rounded-xl text-xs font-bold border ${cardBg} hover:border-amber-500/40 cursor-pointer`}
                          >
                            Adiar +3d
                          </button>
                          <button
                            type="button"
                            onClick={() => setHandoffTask(selectedTask)}
                            className="px-3 py-2 rounded-xl text-xs font-bold bg-violet-500/20 text-violet-400 hover:bg-violet-500/30 flex items-center gap-1.5 cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" /> Enviar p/ Funil
                          </button>
                          {isManager && user?.email && String(selectedTask.assigned_to || '').toLowerCase() !== user.email.toLowerCase() && (
                            <button
                              type="button"
                              onClick={() => handleReassignTask(selectedTask, user.email, user.name || user.email)}
                              className="px-3 py-2 rounded-xl text-xs font-bold bg-sky-500/20 text-sky-400 hover:bg-sky-500/30 flex items-center gap-1.5 cursor-pointer"
                            >
                              <Users className="w-3.5 h-3.5" /> Assumir p/ mim
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    {selectedTask.status !== 'concluida' && (
                      <CrossSellHint
                        customerId={selectedTask.customer_id}
                        isDark={isDark}
                        onRegister={(product) => {
                          setHandoffProduct(product);
                          setHandoffTask(selectedTask);
                        }}
                      />
                    )}

                    {/* Accordion: Histórico / Auditoria da Tarefa */}
                    <div className={`pt-3 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                      <button
                        type="button"
                        onClick={() => setHistoryAccordionOpen((v) => !v)}
                        className="w-full flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 hover:text-amber-400 cursor-pointer py-1"
                      >
                        <span className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-sky-400" />
                          Histórico da Tarefa ({taskHistory.length})
                        </span>
                        <span>{historyAccordionOpen ? '▲' : '▼'}</span>
                      </button>
                      {historyAccordionOpen && (
                        <div className="mt-2 space-y-1.5">
                          {taskHistory.length === 0 ? (
                            <p className={`text-[11px] ${muted}`}>
                              Responsável atual: <strong>{selectedTask.assigned_name || selectedTask.assigned_to || '—'}</strong> · Criada em {String(selectedTask.created_at || '').slice(0, 10)}
                            </p>
                          ) : (
                            taskHistory.map((h) => (
                              <div key={h.id} className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                                <span>{h.summary}</span>
                                <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">
                                  {new Date(h.created_at).toLocaleString('pt-BR')}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Accordion: Últimas Compras */}
                    {customerOrders?.orders?.length > 0 && (
                      <div className={`pt-3 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                        <button
                          type="button"
                          onClick={() => setOrdersAccordionOpen((v) => !v)}
                          className="w-full flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 hover:text-amber-400 cursor-pointer py-1"
                        >
                          <span className="flex items-center gap-1.5">
                            <ShoppingBag className="w-3.5 h-3.5 text-amber-500" />
                            Últimas Compras do Cliente ({customerOrders.orders.length})
                          </span>
                          <span>{ordersAccordionOpen ? '▲' : '▼'}</span>
                        </button>
                        {ordersAccordionOpen && (
                          <div className="mt-2 space-y-1.5">
                            {customerOrders.orders.slice(0, 5).map((o) => (
                              <button
                                key={o.id}
                                type="button"
                                onClick={() => openOrderModalWithOmieSync(o)}
                                className={`w-full text-left px-3 py-2 rounded-xl border flex items-center justify-between text-xs transition hover:border-amber-500/40 cursor-pointer ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                              >
                                <span>{o.supplier || o.origin} · {String(o.order_date || '').slice(0, 10)}</span>
                                <span className="font-black tabular-nums text-emerald-400">{BRL(o.net_amount)}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className={`text-xs ${muted}`}>Selecione uma tarefa na fila à esquerda.</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: ASSISTÊNCIA, MONTAGEM & VISITAS (HENRIQUE / SETOR TÉCNICO) */}
      {activeTab === 'assistencia' && (
        <div className="space-y-6">
          {/* SEÇÃO 1: FILA DO SETOR ASSISTÊNCIA E MONTAGEM (INSTALAÇÕES DE EQUIPAMENTOS VENDIDOS) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black">
                  Fila do Setor: Assistência e Montagem ({sectorTickets.length})
                </h2>
                <p className={`text-xs ${muted}`}>
                  Chamados gerados automaticamente quando um pedido aguarda instalação/montagem (atribuídos ao Henrique enquanto único técnico do setor, ou disponíveis para distribuição).
                </p>
              </div>
            </div>

            {sectorTickets.length === 0 ? (
              <div className={`p-5 rounded-2xl border text-center text-xs ${cardBg} ${muted}`}>
                Nenhum equipamento aguardando instalação/montagem no momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sectorTickets.map((st) => {
                  const schedDate = st.scheduled_for ? String(st.scheduled_for).slice(0, 10) : '';
                  return (
                    <div key={st.id} className={`p-4 rounded-2xl border space-y-3 text-xs ${cardBg}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-500/20 text-amber-400">
                            {st.status === 'agendado' ? `Montagem Agendada (${schedDate})` : 'Aguardando Montagem'}
                          </span>
                          <h3 className="font-black text-sm mt-1.5">{st.customer_name}</h3>
                          <p className={muted}>
                            {st.equipment_summary || 'Equipamento p/ instalação'} {st.customer_city ? `· ${st.customer_city}/${st.customer_state || 'DF'}` : ''}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-sky-500/15 text-sky-400 shrink-0">
                          {st.assigned_name || st.assigned_to || 'Fila do Setor'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="space-y-1 block">
                          <span className={`text-[10px] font-bold ${muted}`}>Programar Data da Montagem</span>
                          <input
                            type="date"
                            defaultValue={schedDate}
                            onChange={async (e) => {
                              const nextDate = e.target.value;
                              if (!nextDate) return;
                              try {
                                const res = await fetch(`${API_BASE_URL}/crm/sector-tickets/${encodeURIComponent(st.id)}/assign`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                                  body: JSON.stringify({ scheduled_for: nextDate }),
                                });
                                const j = await res.json();
                                if (!j.success) throw new Error(j.error);
                                showBanner(`Montagem programada para ${nextDate}!`);
                                await loadAll();
                              } catch (err) {
                                showBanner(err.message, 'error');
                              }
                            }}
                            className={`w-full px-2.5 py-1.5 rounded-lg border text-xs ${cardBg}`}
                          />
                        </label>

                        {isManager ? (
                          <label className="space-y-1 block">
                            <span className={`text-[10px] font-bold ${muted}`}>Distribuir Responsável</span>
                            <select
                              value={st.assigned_to || ''}
                              onChange={async (e) => {
                                const email = e.target.value;
                                const found = teamUsers.find((u) => String(u.email || '').toLowerCase() === email.toLowerCase());
                                const name = email === 'henrique@athenaconsultoria.com.br'
                                  ? 'Henrique (Assistência e Montagem)'
                                  : (found?.name || email || null);
                                try {
                                  const res = await fetch(`${API_BASE_URL}/crm/sector-tickets/${encodeURIComponent(st.id)}/assign`, {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                                    body: JSON.stringify({ assigned_to: email || null, assigned_name: name }),
                                  });
                                  const j = await res.json();
                                  if (!j.success) throw new Error(j.error);
                                  showBanner(email ? `Chamado atribuído para ${name}!` : 'Chamado devolvido à fila do setor!');
                                  await loadAll();
                                } catch (err) {
                                  showBanner(err.message, 'error');
                                }
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs ${cardBg}`}
                            >
                              <option value="">Livre na Fila do Setor</option>
                              <option value="henrique@athenaconsultoria.com.br">Henrique (Assistência e Montagem)</option>
                              {teamUsers
                                .filter((u) => u.email && u.email.toLowerCase() !== 'henrique@athenaconsultoria.com.br')
                                .map((u) => (
                                  <option key={u.id || u.email} value={u.email}>
                                    {u.name || u.email}
                                  </option>
                                ))}
                            </select>
                          </label>
                        ) : !st.assigned_to && user?.email ? (
                          <div className="flex items-end">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await fetch(`${API_BASE_URL}/crm/sector-tickets/${encodeURIComponent(st.id)}/assign`, {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                                    body: JSON.stringify({ assigned_to: user.email, assigned_name: user.name || user.email }),
                                  });
                                  const j = await res.json();
                                  if (!j.success) throw new Error(j.error);
                                  showBanner('Chamado assumido com sucesso!');
                                  await loadAll();
                                } catch (err) {
                                  showBanner(err.message, 'error');
                                }
                              }}
                              className="w-full py-1.5 rounded-lg font-black bg-sky-500 text-slate-950 cursor-pointer"
                            >
                              Assumir Montagem
                            </button>
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {st.customer_phone && (
                          <button
                            type="button"
                            onClick={() => openWhatsApp(st.customer_phone, `Olá ${st.customer_name || ''}, aqui é do setor de Assistência e Montagem da Athena! Vamos alinhar o melhor dia e horário para realizar a instalação do seu equipamento (${st.equipment_summary || ''})?`)}
                            className="px-3 py-1.5 rounded-xl font-bold bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" /> Alinhar no WhatsApp
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await fetch(`${API_BASE_URL}/crm/sector-tickets/${encodeURIComponent(st.id)}/complete`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                                body: JSON.stringify({ installation_date: new Date().toISOString().slice(0, 10) }),
                              });
                              const j = await res.json();
                              if (!j.success) throw new Error(j.error);
                              showBanner('Montagem concluída! Data de instalação gravada no pedido e pós-instalação (+1d) liberado!');
                              await loadAll();
                            } catch (err) {
                              showBanner(err.message, 'error');
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-xl font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 flex items-center gap-1.5 cursor-pointer ml-auto"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Concluir Montagem
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* SEÇÃO 2: VISITAS PREVENTIVAS DE ASSINATURAS */}
          <div className="space-y-3 pt-2 border-t border-slate-800/60">
            <h2 className="text-sm font-black">Visitas Preventivas de Assinaturas ({assistVisits.length})</h2>
          {assistVisits.length === 0 ? (
            <div className={`p-8 rounded-2xl border text-center ${cardBg}`}>
              <p className={`text-sm ${muted}`}>Nenhuma visita de assinatura ativa encontrada.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {assistVisits.map((sub) => {
                const nextDate = sub.next_visit_date ? String(sub.next_visit_date).slice(0, 10) : 'A definir';
                const isOverdue = sub.next_visit_date && nextDate < new Date().toISOString().slice(0, 10);
                return (
                  <div key={sub.id} className={`p-4 rounded-2xl border space-y-2.5 ${cardBg}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                        isOverdue ? 'bg-rose-500/20 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'
                      }`}>
                        {isOverdue ? 'Visita Atrasada' : 'Preventiva Programada'}
                      </span>
                      <span className="text-[11px] font-bold tabular-nums text-amber-400">{nextDate}</span>
                    </div>
                    <div>
                      <h3 className="font-bold text-sm truncate">{sub.customer_name || 'Oficina Assinante'}</h3>
                      <p className={`text-xs ${muted}`}>
                        {sub.plan_name || 'Plano Manutenção'} {sub.assigned_technician_name ? `· Téc.: ${sub.assigned_technician_name}` : ''}
                      </p>
                      {sub.customer_city && (
                        <p className={`text-[11px] ${muted}`}>{sub.customer_city}/{sub.customer_state || 'DF'}</p>
                      )}
                    </div>
                    {sub.customer_phone && (
                      <button
                        type="button"
                        onClick={() => openWhatsApp(sub.customer_phone, `Olá ${sub.customer_name || ''}, aqui é da Assistência Técnica da Athena! Passando para confirmar a visita preventiva programada para ${nextDate}.`)}
                        className="w-full py-2 rounded-xl text-xs font-bold bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" /> Confirmar Visita no WhatsApp
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>
      )}

      {/* TAB: ROTEIROS PRONTOS COM SUB-ABAS */}
      {activeTab === 'scripts' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `Todos (${scripts.length})` },
              { id: 'regua', label: 'Régua 24h–365d' },
              { id: 'reconecta', label: 'Reconecta' },
              { id: 'comercial', label: 'Comercial' },
              { id: 'handoff', label: 'Handoff' },
              { id: 'avaliacao_google', label: 'Avaliação Google' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setScriptCategoryTab(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition border ${
                  scriptCategoryTab === cat.id
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                    : `${cardBg} hover:border-amber-500/30`
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {scripts
              .filter((s) => scriptCategoryTab === 'all' || s.category === scriptCategoryTab)
              .map((s) => (
                <div key={s.id} className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-500/15 text-amber-400">
                      {s.category === 'avaliacao_google' ? 'Avaliação Google' : s.category} · v{s.version || 1}
                    </span>
                    <div className="flex items-center gap-2">
                      {isManager && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingScript({ id: s.id, title: s.title, body: s.body, version: s.version || 1 });
                            if (editScriptDialogRef.current && !editScriptDialogRef.current.open) {
                              editScriptDialogRef.current.showModal();
                            }
                          }}
                          className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer"
                        >
                          Editar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(s.body);
                          showBanner(`Roteiro "${s.title}" copiado!`);
                        }}
                        className="text-[11px] font-bold text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copiar
                      </button>
                    </div>
                  </div>
                  <h3 className="font-bold text-sm flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    {s.title}
                  </h3>
                  <p className={`text-xs leading-relaxed ${muted}`}>{s.body}</p>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* TAB: HANDOFFS */}
      {activeTab === 'settings' && canConfigure && (
        <CrmSettingsPanel isDark={isDark} cardBg={cardBg} muted={muted} />
      )}

      {activeTab === 'handoffs' && (
        <div className="space-y-2">
          {handoffs.length === 0 ? (
            <div className={`p-8 rounded-2xl border text-center ${cardBg}`}>
              <p className={`text-sm ${muted}`}>Nenhum handoff aberto ainda.</p>
            </div>
          ) : (
            handoffs.map((h) => (
              <div key={h.id} className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${cardBg}`}>
                <div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-violet-500/20 text-violet-400">
                    {h.funnel_slug}
                  </span>
                  <h3 className="font-bold text-sm mt-1">{h.customer_name} — {h.desired_product}</h3>
                  {h.next_action && <p className={`text-xs ${muted}`}>{h.next_action}</p>}
                </div>
                <span className="text-xs font-bold text-emerald-400 uppercase">{h.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Modal Handoff */}
      {handoffTask && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitHandoff} className={`w-full max-w-md p-5 rounded-2xl border space-y-4 ${cardBg}`}>
            <h2 className="text-base font-black flex items-center gap-2">
              <ArrowRightLeft className="w-5 h-5 text-violet-400" />
              Handoff — {handoffTask.customer_name}
            </h2>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Funil de Destino</label>
              <select
                value={handoffFunnel}
                onChange={(e) => setHandoffFunnel(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              >
                {handoffFunnels.length === 0 && <option value="fun_comercial_dist">Vendas</option>}
                {handoffFunnels.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.id === 'fun_comercial_dist' ? 'Vendas (distribuição ou representação)' : f.id === 'fun_assistencia' ? 'Assistência Técnica / Manutenção' : f.name}
                  </option>
                ))}
              </select>
            </div>
            {handoffFunnel === 'fun_comercial_dist' && (
              <div className="space-y-1">
                <span className="text-xs font-bold block">Modalidade da venda</span>
                <div className="flex gap-2" role="radiogroup" aria-label="Modalidade da venda">
                  {[['distribuicao', 'Distribuição'], ['representacao', 'Representação']].map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={handoffSaleMode === v}
                      onClick={() => setHandoffSaleMode(v)}
                      className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${handoffSaleMode === v ? 'bg-amber-500 text-slate-950 border-amber-500' : cardBg}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                {handoffSaleMode === 'representacao' && (
                  <select
                    value={handoffSupplier}
                    onChange={(e) => setHandoffSupplier(e.target.value)}
                    aria-label="Fornecedor da representação"
                    className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                  >
                    <option value="EAATA">EAATA</option>
                    <option value="MAHOVI">MAHOVI</option>
                    <option value="Lapek">Lapek</option>
                  </select>
                )}
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-bold block">Produto / Demanda Identificada *</label>
              <input
                required
                value={handoffProduct}
                onChange={(e) => setHandoffProduct(e.target.value)}
                placeholder="Ex.: Scanner EAATA 90 / Reposição Químicos Sigma"
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-bold block">Quantidade</label>
                <input
                  type="number"
                  min="1"
                  value={handoffQty}
                  onChange={(e) => setHandoffQty(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold block">Prazo desejado</label>
                <input
                  type="date"
                  value={handoffDate}
                  onChange={(e) => setHandoffDate(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold block">Orçamento informado (R$)</label>
                <input
                  inputMode="decimal"
                  value={handoffBudget}
                  onChange={(e) => setHandoffBudget(e.target.value)}
                  placeholder="Ex.: 15.000"
                  className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Contexto da necessidade</label>
              <textarea
                rows={3}
                value={handoffNotes}
                onChange={(e) => setHandoffNotes(e.target.value)}
                placeholder="O que o cliente contou, urgência, melhor horário..."
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setHandoffTask(null); setHandoffProduct(''); }}
                className={`px-3 py-2 rounded-xl text-xs font-bold border ${cardBg} cursor-pointer`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-black bg-violet-500 text-white hover:bg-violet-400 flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Enviar Handoff
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Modal Detalhes da Compra */}
      {selectedOrderModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setSelectedOrderModal(null)}>
          <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-lg p-5 rounded-2xl border space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-amber-500" />
                Detalhes da Compra {selectedOrderModal.external_id ? `· #${selectedOrderModal.external_id}` : ''}
              </h2>
              <button type="button" onClick={() => setSelectedOrderModal(null)} className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer">
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div><span className={muted}>Fornecedor:</span> <strong className="block">{selectedOrderModal.supplier || 'Athena'}</strong></div>
              <div><span className={muted}>Modalidade:</span> <strong className="block uppercase">{selectedOrderModal.origin || '—'}</strong></div>
              <div><span className={muted}>Status:</span> <strong className="block uppercase text-emerald-400">{selectedOrderModal.status || 'confirmado'}</strong></div>
              <div><span className={muted}>Data Pedido:</span> <strong className="block tabular-nums">{String(selectedOrderModal.order_date || '').slice(0, 10)}</strong></div>
              <div><span className={muted}>Entrega:</span> <strong className="block tabular-nums">{selectedOrderModal.delivery_date ? String(selectedOrderModal.delivery_date).slice(0, 10) : '—'}</strong></div>
              <div><span className={muted}>Valor Líquido:</span> <strong className="block tabular-nums text-emerald-400">{BRL(selectedOrderModal.net_amount)}</strong></div>
            </div>

            {/* Atualização rápida de Entrega / Instalação / Cancelamento */}
            <div className={`p-3 rounded-xl border text-xs space-y-2 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <p className="text-[10px] font-bold uppercase text-amber-400">Ciclo do Pedido (Entrega, Instalação e Cancelamento)</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="space-y-1 block">
                  <span className={`text-[10px] ${muted}`}>Data Entrega</span>
                  <input
                    type="date"
                    defaultValue={selectedOrderModal.delivery_date ? String(selectedOrderModal.delivery_date).slice(0, 10) : ''}
                    onChange={(e) => setSelectedOrderModal((prev) => prev ? { ...prev, _editDelivery: e.target.value } : prev)}
                    className={`w-full px-2 py-1 rounded border text-xs ${cardBg}`}
                  />
                </label>
                <label className="space-y-1 block">
                  <span className={`text-[10px] ${muted}`}>Data Instalação</span>
                  <input
                    type="date"
                    defaultValue={selectedOrderModal.installation_date ? String(selectedOrderModal.installation_date).slice(0, 10) : ''}
                    onChange={(e) => setSelectedOrderModal((prev) => prev ? { ...prev, _editInstall: e.target.value } : prev)}
                    className={`w-full px-2 py-1 rounded border text-xs ${cardBg}`}
                  />
                </label>
                <label className="space-y-1 block">
                  <span className={`text-[10px] ${muted}`}>Status</span>
                  <select
                    defaultValue={selectedOrderModal.status || 'valido'}
                    onChange={(e) => setSelectedOrderModal((prev) => prev ? { ...prev, _editStatus: e.target.value } : prev)}
                    className={`w-full px-2 py-1 rounded border text-xs ${cardBg}`}
                  >
                    <option value="valido">Válido / Faturado</option>
                    <option value="devolvido_parcial">Devolvido Parcial</option>
                    <option value="cancelado">Cancelado (cancela régua)</option>
                    <option value="devolvido">Devolvido (cancela régua)</option>
                  </select>
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingLifecycle}
                  onClick={() => handleSaveOrderLifecycle(selectedOrderModal.id, {
                    delivery_date: selectedOrderModal._editDelivery !== undefined ? (selectedOrderModal._editDelivery || null) : selectedOrderModal.delivery_date,
                    installation_date: selectedOrderModal._editInstall !== undefined ? (selectedOrderModal._editInstall || null) : selectedOrderModal.installation_date,
                    status: selectedOrderModal._editStatus || selectedOrderModal.status || 'valido',
                  })}
                  className="px-3 py-1.5 rounded-lg text-xs font-black bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-50"
                >
                  {savingLifecycle ? 'Salvando...' : 'Atualizar Pedido e Régua'}
                </button>
              </div>
            </div>

            {/* Origem de Aquisição / Campanha */}
            <div className={`p-3 rounded-xl border text-xs space-y-1 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <p className="text-[10px] font-bold uppercase text-slate-400">Canal de Origem / Campanha</p>
              <p className="font-bold">
                {{
                  google_ads: 'Google Ads',
                  site_organico: 'Site / Google Orgânico',
                  meta_ads: 'Meta Ads (Instagram / Facebook)',
                  instagram_organico: 'Instagram Orgânico',
                  whatsapp_status: 'Status do WhatsApp',
                  indicacao: 'Indicação',
                  equipe_externa: 'Equipe Externa / Prospecção',
                  base_historica: 'Base Histórica',
                  em_analise: 'Em análise (não informado ainda)',
                }[selectedTask?.acquisition_origin || 'em_analise'] || 'Em análise'}
              </p>
            </div>

            {/* Produtos / Itens */}
            <div className="space-y-1.5 pt-2 border-t border-slate-800">
              <p className="text-[10px] font-bold uppercase text-slate-400">Produtos / Itens do Pedido</p>
              {loadingOrderItems ? (
                <p className="text-xs text-amber-400 font-bold">Buscando detalhamento dos produtos direto no Omie...</p>
              ) : Array.isArray(selectedOrderModal.items) && selectedOrderModal.items.length > 0 ? (
                selectedOrderModal.items.map((it, idx) => (
                  <div key={idx} className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <span className="truncate font-semibold">{it.quantity || 1}x {it.product_name}</span>
                    <span className="font-black tabular-nums text-emerald-400 shrink-0">{BRL(it.total_price || it.unit_price)}</span>
                  </div>
                ))
              ) : (
                <div className="space-y-2">
                  <p className={`text-xs ${muted}`}>
                    Não encontrado automaticamente no Omie. Informe o Nº ou ID do pedido no Omie para vincular e puxar os produtos:
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      value={omieLinkInput}
                      onChange={(e) => setOmieLinkInput(e.target.value)}
                      placeholder="Ex.: 49 ou código Omie"
                      className={`flex-1 px-3 py-1.5 rounded-lg text-xs border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'}`}
                    />
                    <button
                      type="button"
                      disabled={linkingOmie || !omieLinkInput.trim()}
                      onClick={async () => {
                        setLinkingOmie(true);
                        try {
                          const res = await fetch(`${API_BASE_URL}/crm/orders/${encodeURIComponent(selectedOrderModal.id)}/link-omie`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                            body: JSON.stringify({ omieRef: omieLinkInput.trim() }),
                          });
                          const j = await res.json();
                          if (!j.success) throw new Error(j.error || 'Pedido não encontrado');
                          setSelectedOrderModal((prev) => prev ? { ...prev, items: j.data.items, external_id: j.data.omieOrderNumber } : prev);
                          setOmieLinkInput('');
                          showBanner('Pedido vinculado ao Omie e produtos importados!');
                        } catch (err) {
                          showBanner(err.message, 'error');
                        } finally {
                          setLinkingOmie(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-50"
                    >
                      {linkingOmie ? 'Buscando...' : 'Vincular Omie'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {selectedOrderModal.notes && (
              <p className={`text-[11px] pt-2 border-t border-slate-800 ${muted}`}>{selectedOrderModal.notes}</p>
            )}
          </div>
        </div>
      )}

      {/* Modal Nova Tarefa / Mensagem para Subordinado */}
      {newTaskOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTask} className={`w-full max-w-md p-5 rounded-2xl border space-y-4 ${cardBg}`}>
            <h2 className="text-base font-black flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-400" />
              Delegar Tarefa / Mensagem para Equipe
            </h2>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Responsável *</label>
              <select
                value={newTaskForm.assigned_to}
                onChange={(e) => setNewTaskForm({ ...newTaskForm, assigned_to: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              >
                {user?.email && (
                  <option value={user.email}>Eu mesmo ({user.name || user.email})</option>
                )}
                <option value="admathenas2026@gmail.com">Nathália (Pós-Venda / Administrativo)</option>
                {teamUsers
                  .filter((u) => u.email && u.email.toLowerCase() !== 'admathenas2026@gmail.com' && u.email.toLowerCase() !== String(user?.email || '').toLowerCase())
                  .map((u) => (
                    <option key={u.id || u.email} value={u.email}>
                      {u.name || u.email} ({u.role})
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Título da Tarefa *</label>
              <input
                required
                value={newTaskForm.title}
                onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })}
                placeholder="Ex.: Retornar cliente Direction Car hoje até 16h"
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-bold block">Prioridade</label>
                <select
                  value={newTaskForm.priority}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, priority: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                >
                  <option value="P0">P0 (Crítico)</option>
                  <option value="P1">P1 (Alto)</option>
                  <option value="P2">P2 (Médio)</option>
                  <option value="P3">P3 (Normal)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold block">Vencimento</label>
                <input
                  type="date"
                  value={newTaskForm.due_date}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, due_date: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Mensagem / Instrução do Gestor</label>
              <textarea
                rows={4}
                value={newTaskForm.description}
                onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })}
                placeholder="Escreva a orientação detalhada que aparecerá na Central de Tarefas do subordinado..."
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewTaskOpen(false)} className={`px-3 py-2 rounded-xl text-xs font-bold border ${cardBg} cursor-pointer`}>
                Cancelar
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 flex items-center gap-1.5 cursor-pointer">
                <Send className="w-3.5 h-3.5" /> Enviar Tarefa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Native <dialog> Modal: Editar Roteiro Versionado (Admin/Gestora) */}
      <dialog
        ref={editScriptDialogRef}
        aria-labelledby={editScriptTitleId}
        onClose={() => {
          if (editScriptDialogRef.current) editScriptDialogRef.current.returnValue = '';
          setEditingScript(null);
        }}
        className={`w-full max-w-lg p-0 rounded-2xl border shadow-2xl ${
          isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingScript) return;
            setSavingScript(true);
            try {
              const res = await fetch(`${API_BASE_URL}/crm/scripts/${editingScript.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                body: JSON.stringify({ title: editingScript.title, body: editingScript.body }),
              });
              const j = await res.json();
              if (!j.success) throw new Error(j.error || 'Erro ao salvar roteiro');
              if (editScriptDialogRef.current?.open) {
                editScriptDialogRef.current.returnValue = '';
                editScriptDialogRef.current.close();
              }
              setEditingScript(null);
              showBanner(`Roteiro atualizado para v${j.data?.version || (editingScript.version + 1)}!`);
              await loadAll();
            } catch (err) {
              showBanner(err.message, 'error');
            } finally {
              setSavingScript(false);
            }
          }}
          className="p-5 space-y-4 text-xs"
        >
          <h1 id={editScriptTitleId} className="text-base font-black">
            Editar Roteiro Oficial (v{editingScript?.version || 1} → v{(editingScript?.version || 1) + 1})
          </h1>
          <div className="space-y-1">
            <label htmlFor="edit-script-title-input" className="text-xs font-bold block">Título</label>
            <input
              id="edit-script-title-input"
              required
              autoFocus
              value={editingScript?.title || ''}
              onChange={(e) => setEditingScript((prev) => (prev ? { ...prev, title: e.target.value } : prev))}
              className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-script-body-input" className="text-xs font-bold block">
              Mensagem (mantenha variáveis como {'{{nome}}'}, {'{{produto}}'}, {'{{telefone_posvenda}}'})
            </label>
            <textarea
              id="edit-script-body-input"
              required
              rows={5}
              value={editingScript?.body || ''}
              onChange={(e) => setEditingScript((prev) => (prev ? { ...prev, body: e.target.value } : prev))}
              className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (editScriptDialogRef.current?.open) {
                  editScriptDialogRef.current.returnValue = '';
                  editScriptDialogRef.current.close();
                }
                setEditingScript(null);
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold border ${cardBg} cursor-pointer`}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingScript}
              className="px-4 py-2 rounded-xl text-xs font-black bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-50"
            >
              {savingScript ? 'Salvando...' : 'Salvar Nova Versão'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Native <dialog> Modal: Concluir Tarefa com Resultado Oficial do Plano Diretor */}
      <dialog
        ref={completeDialogRef}
        aria-labelledby={completeTitleId}
        onClose={() => {
          if (completeDialogRef.current) completeDialogRef.current.returnValue = '';
          setCompletingTask(null);
        }}
        className={`w-full max-w-md p-0 rounded-2xl border shadow-2xl ${isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'}`}
      >
        <form onSubmit={handleConfirmCompleteTask} className="p-5 space-y-4">
          <h1 id={completeTitleId} className="text-base font-black flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-amber-500" aria-hidden="true" />
            Registrar Resultado da Tarefa
          </h1>
          <div className="space-y-1">
            <label htmlFor={resultSelectId} className="text-xs font-bold block">Resultado do Contato *</label>
            <select
              id={resultSelectId}
              autoFocus
              value={completeResultType}
              onChange={(e) => setCompleteResultType(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
            >
              <option value="respondeu">Cliente respondeu (segue cadência / D30–D180 no Reconecta)</option>
              <option value="satisfeito">Cliente satisfeito (sem pendências)</option>
              <option value="sem_resposta">Sem resposta (agenda 2ª tentativa D+7 ou pausa 90d)</option>
              <option value="sem_interesse">Sem interesse (card do funil Vendas vai para Perdido)</option>
              <option value="necessidade">Nova necessidade / interesse comercial (abre Handoff)</option>
              <option value="pendencia">Reclamação / Pendência aberta (cria P0 e suspende ofertas)</option>
              <option value="recusou_contato">Recusou contato (marca Não Contatar e cancela fila)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={resultNotesId} className="text-xs font-bold block">
              {completeResultType === 'pendencia' ? 'Descrição do Problema / Reclamação *' : 'Resumo / Observação (opcional)'}
            </label>
            <textarea
              id={resultNotesId}
              rows={3}
              required={completeResultType === 'pendencia'}
              value={completeNotes}
              onChange={(e) => setCompleteNotes(e.target.value)}
              placeholder={completeResultType === 'pendencia' ? 'Descreva o ocorrido para tratativa P0...' : 'Resumo rápido da resposta do cliente...'}
              className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
            />
          </div>
          {['respondeu', 'satisfeito'].includes(completeResultType) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="sm:col-span-2 space-y-1 block">
                <span className="text-xs font-bold block">Próxima ação {completeNextDate ? '*' : '(se houver)'}</span>
                <input
                  value={completeNextAction}
                  required={Boolean(completeNextDate)}
                  onChange={(e) => setCompleteNextAction(e.target.value)}
                  placeholder="Ex.: enviar orçamento do macaco de transmissão"
                  className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-bold block">Quando</span>
                <input
                  type="date"
                  value={completeNextDate}
                  onChange={(e) => setCompleteNextDate(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
                />
              </label>
              <p className={`sm:col-span-3 text-[11px] ${muted}`}>Com data, a próxima ação vira uma tarefa para o mesmo responsável.</p>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeCompleteModal}
              className={`px-3 py-2 rounded-xl text-xs font-bold border ${cardBg} cursor-pointer`}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl text-xs font-black bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              Confirmar e Concluir
            </button>
          </div>
        </form>
      </dialog>
    </div>
    </div>
  );
}
