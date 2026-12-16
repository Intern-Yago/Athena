import React, { useState, useEffect, useCallback } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import LoginPage from './components/LoginPage';
import Topbar from './components/Topbar';
import SidebarDrawer from './components/SidebarDrawer';
import HomeDashboard from './components/HomeDashboard';
import FunnelsListPage from './components/FunnelsListPage';
import KanbanBoard from './components/KanbanBoard';
import RadarView from './components/RadarView';
import CustomersView from './components/CustomersView';
import EquipmentsView from './components/EquipmentsView';
import AgendaView from './components/AgendaView';
import LeadModal from './components/LeadModal';
import ImportSpreadsheetModal from './components/ImportSpreadsheetModal';
import FunnelModal from './components/FunnelModal';
import StageModal from './components/StageModal';
import TeamManagementView from './components/TeamManagementView';
import AgentAgencyView from './components/AgentAgencyView';
import TasksCenterView from './components/TasksCenterView';
import TeamTasksView from './components/TeamTasksView';
import CatalogSalesView from './components/CatalogSalesView';
import GlobalSearchModal from './components/GlobalSearchModal';
import SubscriptionsView from './components/SubscriptionsView';
import CreateEmployeeModal from './components/CreateEmployeeModal';
import AccountSettingsModal from './components/AccountSettingsModal';
import ForceChangePasswordModal from './components/ForceChangePasswordModal';
import VoucherPage from './components/vouchers/VoucherPage';
import { cancelAppointmentsForLead, saveOfflineWorkshopStatus } from './utils/workshopsFallback';
import { Loader2, AlertCircle, CheckCircle } from 'lucide-react';
import { screenAccess } from './utils/screenAccess';

function CRMContent() {
  const { user, loading: authLoading, API_BASE_URL, getAuthHeaders, syncRole } = useAuth();
  const { isDark } = useTheme();

  // Rotas: '/' | '/funil' | '/funil?id=...' | '/radar'
  const [currentPath, setCurrentPath] = useState(() => {
    return window.location.pathname + window.location.search || '/';
  });

  const [funnels, setFunnels] = useState([]);
  const [activeFunnelId, setActiveFunnelId] = useState('');
  const [leads, setLeads] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [notification, setNotification] = useState(null);

  // Modais
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [editingLead, setEditingLead] = useState(null);
  const [leadTargetStageId, setLeadTargetStageId] = useState('');

  const [isFunnelModalOpen, setIsFunnelModalOpen] = useState(false);
  const [editingFunnel, setEditingFunnel] = useState(null);

  const [isStageModalOpen, setIsStageModalOpen] = useState(false);
  const [editingStage, setEditingStage] = useState(null);

  // Modais de Equipe e Configurações de Conta
  const [isCreateEmployeeOpen, setIsCreateEmployeeOpen] = useState(false);
  const [isAccountSettingsOpen, setIsAccountSettingsOpen] = useState(false);

  // Agência de Agentes IA: execução em background + toast clicável global
  const [agentJobsRunning, setAgentJobsRunning] = useState([]);
  const [agentToast, setAgentToast] = useState(null);
  const [pendingAgentResult, setPendingAgentResult] = useState(null);

  // Notificações globais de visitas técnicas (Assinaturas) + Permissões em tempo real
  const [subNotifications, setSubNotifications] = useState([]);
  const [crmPermissions, setCrmPermissions] = useState({});

  const loadSubscriptionNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const [nRes, pRes, cRes] = await Promise.all([
        fetch(`${API_BASE_URL}/crm/subscriptions/notifications?_t=${Date.now()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/my-permissions?_t=${Date.now()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/notifications?_t=${Date.now()}`, { headers: getAuthHeaders() }).catch(() => null),
      ]);
      const [nData, pData, cData] = await Promise.all([nRes.json(), pRes.json(), cRes ? cRes.json().catch(() => ({})) : {}]);
      // Avisos da equipe (vencimento, atraso, transferência) + alertas de visitas técnicas, no mesmo sino
      const crmNotifs = (cData?.success && Array.isArray(cData.data) ? cData.data : [])
        .filter((n) => !n.read_at)
        .map((n) => ({
          id: `crm:${n.id}`,
          title: n.title,
          message: n.message || '',
          alert_level: (n.kind === 'atraso' || n.kind === 'cobranca') ? 'overdue' : 'info',
          route: n.route || '/tarefas',
        }));
      if (nData.success && Array.isArray(nData.data)) setSubNotifications([...crmNotifs, ...nData.data]);
      else setSubNotifications(crmNotifs);
      if (pData.success && pData.data) {
        setCrmPermissions(pData.data);
        if (pData.data.role && typeof syncRole === 'function') syncRole(pData.data.role);
      }
    } catch (_) {}
  }, [user, API_BASE_URL, getAuthHeaders]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('athena_crm_sidebar_collapsed') === '1');
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [taskSummary, setTaskSummary] = useState({});

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('athena_crm_sidebar_collapsed', next ? '1' : '0');
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!user) return;
    loadSubscriptionNotifications();
    fetch(`${API_BASE_URL}/crm/tasks/summary`, { headers: getAuthHeaders() })
      .then((r) => r.json())
      .then((j) => { if (j.success && j.data) setTaskSummary(j.data); })
      .catch(() => {});
    const timer = setInterval(loadSubscriptionNotifications, 60000);
    return () => clearInterval(timer);
  }, [user, loadSubscriptionNotifications, API_BASE_URL, getAuthHeaders]);

  const handleDismissSubNotification = async (notifId) => {
    setSubNotifications((prev) => prev.filter((n) => n.id !== notifId));
    if (String(notifId).startsWith('crm:')) {
      fetch(`${API_BASE_URL}/crm/notifications/${encodeURIComponent(String(notifId).slice(4))}/read`, {
        method: 'POST',
        headers: getAuthHeaders(),
      }).catch(() => {});
      return;
    }
    try {
      await fetch(`${API_BASE_URL}/crm/subscriptions/notifications/${notifId}/dismiss`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
    } catch (_) {}
  };

  useEffect(() => {
    if (!user) return;
    const r = String(user.role || '').toLowerCase();
    const isAdmin = r === 'admin';
    const isTech = r === 'tecnico';
    const isAdminFin = r === 'administrativo' || r === 'financeiro';
    const can = screenAccess(user, crmPermissions);
    void isTech; void isAdminFin;

    let blocked = false;
    if (currentPath === '/agentes' && !can.ai) blocked = true;
    else if (currentPath === '/equipe' && !isAdmin) blocked = true;
    else if (currentPath === '/tarefas-equipe' && !can.teamTasks) blocked = true;
    else if (currentPath === '/agenda' && !can.agenda) blocked = true;
    else if (currentPath.startsWith('/assinaturas') && !can.subscriptions) blocked = true;
    else if (currentPath.startsWith('/funil') && !can.funnels) blocked = true;
    else if (currentPath === '/radar' && !can.radar) blocked = true;
    else if (currentPath.startsWith('/produtos') && !can.products) blocked = true;
    else if (currentPath.startsWith('/equipamentos') && !can.equipment) blocked = true;

    if (blocked) {
      window.history.replaceState({}, '', '/');
      setCurrentPath('/');
      showNotification('Acesso restrito ao seu perfil.', 'error');
    }
  }, [user, currentPath, crmPermissions]);

  const runAgentInBackground = async (agent, body) => {
    const jobId = `job_${Date.now()}`;
    setAgentJobsRunning((prev) => [...prev, { jobId, agentId: agent.id, agentName: agent.name }]);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/agents/${agent.id}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Erro ao executar agente');

      const resultObj = { agent, output: data.data, completedAt: Date.now() };
      setPendingAgentResult(resultObj);
      setAgentToast({
        type: 'success',
        agentName: agent.name,
        message: `${agent.name} terminou a tarefa — Clique para ver o resultado`,
        resultObj,
      });
      return data.data;
    } catch (err) {
      const resultObj = { agent, output: { error: err.message }, completedAt: Date.now() };
      setPendingAgentResult(resultObj);
      setAgentToast({
        type: 'error',
        agentName: agent.name,
        message: `Erro em ${agent.name}: ${err.message}`,
        resultObj,
      });
      return { error: err.message };
    } finally {
      setAgentJobsRunning((prev) => prev.filter((j) => j.jobId !== jobId));
    }
  };

  // Sincroniza rota com URL do navegador
  const navigateTo = (path) => {
    window.history.pushState({}, '', path);
    setCurrentPath(path);
  };

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Card de outro funil (ex.: "Acompanhamento de pós-venda" no card do Vendas): troca de funil e abre o card
  const pendingOpenLeadRef = React.useRef(null);
  useEffect(() => {
    const onOpen = (e) => {
      const { funnelId, leadId } = e.detail || {};
      if (!funnelId || !leadId) return;
      pendingOpenLeadRef.current = leadId;
      navigateTo(`/funil?id=${funnelId}`);
    };
    window.addEventListener('crm:open-lead', onOpen);
    return () => window.removeEventListener('crm:open-lead', onOpen);
  });
  useEffect(() => {
    const wanted = pendingOpenLeadRef.current;
    if (!wanted || !leads.length) return;
    const found = leads.find((l) => l.id === wanted);
    if (!found) return;
    pendingOpenLeadRef.current = null;
    setEditingLead(found);
    setIsLeadModalOpen(true);
  }, [leads]);

  // Extrai id do funil da URL (ex: /funil?id=fun_123)
  useEffect(() => {
    if (currentPath.startsWith('/funil')) {
      const params = new URLSearchParams(window.location.search);
      const urlId = params.get('id');
      if (urlId) {
        setActiveFunnelId(urlId);
      } else {
        setActiveFunnelId('');
      }
    }
  }, [currentPath]);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  // Carrega Funis
  const loadFunnels = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/crm/funnels?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: getAuthHeaders()
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setFunnels(data.data);
      }
    } catch (err) {
      console.error('Erro ao carregar funis:', err);
    }
  }, [API_BASE_URL, getAuthHeaders]);

  // Carrega Todos os Leads ou Leads do Funil Ativo
  const loadLeads = useCallback(async (funnelId = '') => {
    try {
      setLeads([]);
      const url = funnelId 
        ? `${API_BASE_URL}/crm/leads?funnelId=${funnelId}&_t=${Date.now()}` 
        : `${API_BASE_URL}/crm/leads?_t=${Date.now()}`;
      const res = await fetch(url, { 
        cache: 'no-store',
        headers: getAuthHeaders() 
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setLeads(data.data);
      }
    } catch (err) {
      console.error('Erro ao carregar leads:', err);
    }
  }, [API_BASE_URL, getAuthHeaders]);

  useEffect(() => {
    if (user) {
      setLoadingData(true);
      loadFunnels()
        .then(() => loadLeads(activeFunnelId))
        .finally(() => setLoadingData(false));
    }
  }, [user, loadFunnels, activeFunnelId, loadLeads]);

  const activeFunnel = funnels.find(f => f.id === activeFunnelId) || null;

  // -------------------------------------------------------------
  // HANDLERS: FUNIS
  // -------------------------------------------------------------
  const handleSaveFunnel = async (formData) => {
    try {
      const url = editingFunnel 
        ? `${API_BASE_URL}/crm/funnels/${editingFunnel.id}`
        : `${API_BASE_URL}/crm/funnels`;
      const method = editingFunnel ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify(formData)
      });
      const data = await res.json();

      if (!res.ok || !data.success) throw new Error(data.error || 'Falha ao salvar funil.');

      showNotification(editingFunnel ? 'Funil atualizado!' : 'Novo funil criado!');
      setIsFunnelModalOpen(false);
      setEditingFunnel(null);
      await loadFunnels();

      if (!editingFunnel && data.data?.id) {
        navigateTo(`/funil?id=${data.data.id}`);
      }
    } catch (err) {
      showNotification(err.message, 'error');
    }
  };

  const handleDeleteFunnel = async (funnelId) => {
    try {
      const res = await fetch(`${API_BASE_URL}/crm/funnels/${funnelId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (!res.ok) throw new Error('Falha ao excluir funil.');

      showNotification('Funil excluído com sucesso.');
      setIsFunnelModalOpen(false);
      setEditingFunnel(null);
      navigateTo('/funil');
      await loadFunnels();
    } catch (err) {
      showNotification(err.message, 'error');
    }
  };

  // -------------------------------------------------------------
  // HANDLERS: ETAPAS
  // -------------------------------------------------------------
  const handleSaveStage = async (formData) => {
    try {
      const url = editingStage
        ? `${API_BASE_URL}/crm/stages/${editingStage.id}`
        : `${API_BASE_URL}/crm/funnels/${activeFunnelId}/stages`;
      const method = editingStage ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify(formData)
      });
      const data = await res.json();

      if (!res.ok || !data.success) throw new Error(data.error || 'Falha ao salvar etapa.');

      // Se informou targetOrder e temos as etapas carregadas, reordena
      if (formData.targetOrder !== undefined && activeFunnel) {
        const currentStages = [...(activeFunnel.stages || [])];
        const savedId = editingStage?.id || data.data?.id;
        const filtered = currentStages.filter(s => s.id !== savedId);
        filtered.splice(formData.targetOrder, 0, { id: savedId });
        const newOrderIds = filtered.map(s => s.id);

        await fetch(`${API_BASE_URL}/crm/stages/reorder`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify({ funnelId: activeFunnelId, stageIds: newOrderIds })
        });
      }

      showNotification(editingStage ? 'Coluna atualizada!' : 'Nova coluna criada!');
      setIsStageModalOpen(false);
      setEditingStage(null);
      await loadFunnels();
    } catch (err) {
      showNotification(err.message, 'error');
    }
  };

  const handleReorderStages = async (reorderedStageIds) => {
    try {
      // Atualização otimista no estado local
      setFunnels(prev => prev.map(f => {
        if (f.id === activeFunnelId) {
          const stageMap = new Map((f.stages || []).map(s => [s.id, s]));
          const newStages = reorderedStageIds.map((id, idx) => ({ ...stageMap.get(id), order: idx }));
          return { ...f, stages: newStages };
        }
        return f;
      }));

      await fetch(`${API_BASE_URL}/crm/stages/reorder`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ funnelId: activeFunnelId, stageIds: reorderedStageIds })
      });
    } catch (err) {
      console.warn('Erro ao salvar reordenação de colunas:', err.message);
      await loadFunnels();
    }
  };

  const handleDeleteStage = async (stageId) => {
    try {
      const res = await fetch(`${API_BASE_URL}/crm/stages/${stageId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (!res.ok) throw new Error('Falha ao excluir etapa.');

      showNotification('Coluna excluída.');
      setIsStageModalOpen(false);
      setEditingStage(null);
      await loadFunnels();
      await loadLeads(activeFunnelId);
    } catch (err) {
      showNotification(err.message, 'error');
    }
  };

  // -------------------------------------------------------------
  // HANDLERS: LEADS
  // -------------------------------------------------------------
  const handleSaveLead = async (formData) => {
    try {
      const isRadar = editingLead && String(editingLead.id).startsWith('radar_lead_');
      const workshopId = isRadar ? Number(editingLead.id.replace('radar_lead_', '')) : (editingLead?.radarWorkshopId || null);
      const targetStage = formData.stage_id || formData.stageId || editingLead?.stage_id;

      if (targetStage === 'stg_exp_1') {
        cancelAppointmentsForLead(editingLead?.id, workshopId, formData.name || editingLead?.name);
      }

      if (isRadar && workshopId) {
        let radarStatus = 'Não Visitado';
        if (targetStage === 'stg_exp_1') radarStatus = 'Não Visitado';
        else if (targetStage === 'stg_exp_2') radarStatus = 'Visita Agendada';
        else if (targetStage === 'stg_exp_3') radarStatus = 'Visitado';
        else if (targetStage === 'stg_exp_4') radarStatus = 'Negociação';
        else if (targetStage === 'stg_exp_5') radarStatus = 'Cliente Athena';

        saveOfflineWorkshopStatus(workshopId, { status: radarStatus, observacoes: formData.notes });
      }

      const url = editingLead
        ? `${API_BASE_URL}/crm/leads/${editingLead.id}`
        : `${API_BASE_URL}/crm/leads`;
      const method = editingLead ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify(formData)
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        if (isRadar) {
          showNotification('Oficina atualizada e sincronizada com sucesso!');
          setIsLeadModalOpen(false);
          setEditingLead(null);
          return;
        }
        throw new Error(data.error || 'Falha ao salvar lead.');
      }

      showNotification(editingLead ? 'Lead atualizado!' : 'Lead adicionado ao funil!');
      setIsLeadModalOpen(false);
      setEditingLead(null);
      await loadLeads(activeFunnelId);
    } catch (err) {
      showNotification(err.message, 'error');
    }
  };

  const handleDeleteLead = async (leadId) => {
    try {
      const res = await fetch(`${API_BASE_URL}/crm/leads/${leadId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (!res.ok) throw new Error('Falha ao excluir lead.');

      showNotification('Lead excluído.');
      setIsLeadModalOpen(false);
      setEditingLead(null);
      await loadLeads(activeFunnelId);
    } catch (err) {
      showNotification(err.message, 'error');
    }
  };

  const handleMoveLeadStage = async (leadId, targetStageId, extraLead = null) => {
    // Se for um card do radar_workshops.json ainda sem ID no banco
    if (String(leadId).startsWith('radar_lead_')) {
      const workshopId = Number(leadId.replace('radar_lead_', ''));
      let radarStatus = 'Não Visitado';
      if (targetStageId === 'stg_exp_1') {
        radarStatus = 'Não Visitado';
        cancelAppointmentsForLead(leadId, workshopId, extraLead?.name || extraLead?.company);
      }
      else if (targetStageId === 'stg_exp_2') radarStatus = 'Visita Agendada';
      else if (targetStageId === 'stg_exp_3') radarStatus = 'Visitado';
      else if (targetStageId === 'stg_exp_4') radarStatus = 'Negociação';
      else if (targetStageId === 'stg_exp_5') radarStatus = 'Cliente Athena';

      // preserva a marcação de cliente (cli) ao mudar o status da visita
      saveOfflineWorkshopStatus(workshopId, { status: radarStatus });

      document.querySelectorAll('iframe').forEach(ifr => {
        try {
          ifr.contentWindow?.postMessage({
            type: 'SYNC_LEAD_TO_RADAR',
            workshopId,
            status: radarStatus
          }, '*');
        } catch (_) {}
      });

      await handleConvertWorkshopToLead({ 
        id: workshopId, 
        st: radarStatus, 
        nome: extraLead?.name || extraLead?.company || extraLead?.nome || 'Oficina DF'
      });
      return;
    }

    // Optimistic update
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, stage_id: targetStageId } : l));

    // Sincronização automática com o Radar de Expansão DF se o lead pertencer ao funil de expansão
    const movedLead = leads.find(l => l.id === leadId);
    const isExpansao = movedLead && (movedLead.funnel_id === 'fun_expansao_df' || activeFunnelId === 'fun_expansao_df');

    if (targetStageId === 'stg_exp_1') {
      let workshopId = null;
      const match = movedLead?.notes?.match(/\[Radar ID:\s*(\d+)\]/);
      if (match) workshopId = match[1];
      cancelAppointmentsForLead(leadId, workshopId, movedLead?.name || movedLead?.company);
    }

    if (isExpansao) {
      let radarStatus = 'Não Visitado';
      if (targetStageId === 'stg_exp_1') radarStatus = 'Não Visitado';
      else if (targetStageId === 'stg_exp_2') radarStatus = 'Visita Agendada';
      else if (targetStageId === 'stg_exp_3') radarStatus = 'Visitado';
      else if (targetStageId === 'stg_exp_4') radarStatus = 'Visitado';
      else if (targetStageId === 'stg_exp_5') radarStatus = 'Cliente Athena';

      // Identifica ID da oficina no Radar
      let workshopId = null;
      const match = movedLead.notes?.match(/\[Radar ID:\s*(\d+)\]/);
      if (match) workshopId = match[1];

      // Atualiza localStorage compartilhado entre CRM e radar.html
      // Atualiza o armazenamento compartilhado com o radar.html preservando a marcação de cliente
      if (workshopId) saveOfflineWorkshopStatus(workshopId, { status: radarStatus });

      // Envia notificação em tempo real caso o iframe do radar esteja montado
      const iframes = document.querySelectorAll('iframe');
      iframes.forEach(ifr => {
        try {
          ifr.contentWindow?.postMessage({
            type: 'SYNC_LEAD_TO_RADAR',
            workshopId,
            cnpj: movedLead.cnpj,
            name: movedLead.name,
            status: radarStatus
          }, '*');
        } catch (_) {}
      });
    }

    try {
      const res = await fetch(`${API_BASE_URL}/crm/leads/${leadId}/stage`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          stageId: targetStageId,
          reason: extraLead?.loss_reason || undefined,
          orderMode: extraLead?.won_order_mode || undefined,
          orderRef: extraLead?.won_order_ref || undefined,
          orderAmount: extraLead?.won_order_amount || undefined,
          orderSupplier: extraLead?.won_order_supplier || undefined,
          orderProduct: extraLead?.won_order_product || undefined,
          needsInstallation: extraLead?.won_needs_installation || undefined,
        })
      });
      if (!res.ok) {
        const errJ = await res.json().catch(() => ({}));
        if (errJ?.error) showNotification(errJ.error, 'error');
        loadLeads(activeFunnelId);
      }
    } catch (err) {
      console.error('Erro ao mover lead:', err);
      loadLeads(activeFunnelId);
    }
  };

  // Sincronização bidirecional: Oficina do Radar de Expansão -> Lead do Funil de Expansão DF
  const handleConvertWorkshopToLead = async (workshop) => {
    // Mapeia status do Radar para estágio correspondente no Funil de Expansão DF
    let targetStageId = 'stg_exp_1';
    if (workshop.st === 'Visita Agendada' || workshop.st === 'Agendado') targetStageId = 'stg_exp_2';
    else if (workshop.st === 'Visitado' || workshop.st === 'Já Visitado' || workshop.st === 'Visita Realizada') targetStageId = 'stg_exp_3';
    else if (workshop.st === 'Negociação') targetStageId = 'stg_exp_4';
    else if (workshop.st === 'Cliente Athena' || workshop.st === 'Parceria Fechada') targetStageId = 'stg_exp_5';

    // Procura se já existe lead correspondente a esta oficina no CRM
    const existingLead = leads.find(l => 
      (l.funnel_id === 'fun_expansao_df') &&
      ((workshop.id && l.notes?.includes(`[Radar ID: ${workshop.id}]`)) ||
       (workshop.cnpj && l.cnpj && l.cnpj.replace(/\D/g, '') === String(workshop.cnpj).replace(/\D/g, '')) ||
       (l.name && workshop.nome && l.name.trim().toLowerCase() === workshop.nome.trim().toLowerCase()))
    );

    const workshopDisplayName = workshop.nome || workshop.name || workshop.company || existingLead?.name || 'Oficina DF';

    if (existingLead) {
      // Se já existe e mudou de estágio, move o lead
      if (existingLead.stage_id !== targetStageId) {
        await handleMoveLeadStage(existingLead.id, targetStageId, { name: workshopDisplayName });
        showNotification(`Lead "${workshopDisplayName}" atualizado para o estágio correspondente no Funil.`);
      }
    } else {
      // Cria o lead automaticamente na etapa correta do Funil de Expansão DF
      try {
        const leadPayload = {
          funnelId: 'fun_expansao_df',
          funnel_id: 'fun_expansao_df',
          stageId: targetStageId,
          stage_id: targetStageId,
          name: workshopDisplayName,
          company: workshop.rz || workshop.company || workshopDisplayName,
          document: workshop.cnpj || '',
          cnpj: workshop.cnpj || '',
          phone: workshop.tel || workshop.phone || '',
          email: workshop.email || '',
          address: workshop.end || workshop.address || '',
          ra_df: workshop.ra || workshop.ra_df || 'DF',
          value: 0,
          notes: `Oficina sincronizada via Radar de Expansão DF • Categoria: ${workshop.cat || 'Mecânica Geral'} [Radar ID: ${workshop.id}]`
        };

        const res = await fetch(`${API_BASE_URL}/crm/leads`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(leadPayload)
        });
        const data = await res.json();
        if (data.success && data.data) {
          setLeads(prev => [data.data, ...prev]);
          showNotification(`Oficina "${workshopDisplayName}" sincronizada no Funil de Expansão!`);
        }
      } catch (err) {
        console.error('Erro ao sincronizar oficina para o funil de expansão:', err);
      }
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-amber-500">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  // Link do QR do voucher: abre sem login (só mostra o voucher); a equipe logada também dá baixa.
  const voucherMatch = window.location.pathname.match(/^\/voucher\/([^/]+)/);
  if (voucherMatch) {
    return <VoucherPage code={decodeURIComponent(voucherMatch[1])} />;
  }

  if (!user) {
    return <LoginPage />;
  }

  // Define título do Header de acordo com a tela
  const getHeaderTitle = () => {
    if (currentPath === '/') return 'Painel de Controle';
    if (currentPath.startsWith('/crm2')) return 'Central de Tarefas & Pós-Venda';
    if (currentPath === '/radar') return 'Radar de Expansão DF';
    if (currentPath === '/equipe') return 'Equipe Comercial & Acessos';
    if (currentPath === '/tarefas') return 'Central de Tarefas & Pós-Venda';
    if (currentPath === '/tarefas-equipe') return 'Tarefas da Equipe';
    if (currentPath.startsWith('/produtos')) return 'Produtos & Vendas';
    if (currentPath === '/equipamentos') return 'Equipamentos & Valores';
    if (currentPath === '/agenda') return 'Agenda Comercial';
    if (currentPath.startsWith('/clientes')) return 'Clientes';
    if (currentPath === '/agentes') return 'Agência de Agentes IA';
    if (currentPath.startsWith('/assinaturas')) return 'Assinaturas & Manutenção';
    if (currentPath === '/configuracoes') return 'Minha Conta & Segurança';
    if (currentPath.startsWith('/funil') && activeFunnel) return activeFunnel.name;
    if (currentPath.startsWith('/funil')) return 'Funis de Vendas';
    return 'Athena CRM';
  };

  return (
    <div className={`h-screen max-h-screen flex transition-colors overflow-hidden font-sans ${
      isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
    }`}>
      {/* Sidebar Fixa Colapsável (Desktop) */}
      <SidebarDrawer
        variant="rail"
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
        currentRoute={currentPath}
        onNavigate={navigateTo}
        onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
        crmPermissions={crmPermissions}
        taskSummary={taskSummary}
        funnels={funnels}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
      {/* Toast Notification */}
      {notification && (
        <div className={`fixed top-4 right-4 z-50 px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-xs font-bold border transition-all animate-in fade-in slide-in-from-top-4 ${
          notification.type === 'error'
            ? 'bg-red-950/90 border-red-500 text-red-200'
            : 'bg-emerald-950/90 border-emerald-500 text-emerald-200'
        }`}>
          {notification.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle className="w-4 h-4 shrink-0" />}
          <span>{notification.msg}</span>
        </div>
      )}

      {/* Top Header */}
      <Topbar
        onOpenMenu={() => setIsMenuOpen(true)}
        currentRoute={currentPath}
        pageTitle={getHeaderTitle()}
        onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
        notifications={subNotifications}
        onNavigate={navigateTo}
        onDismissNotification={handleDismissSubNotification}
        onBack={
          // Voltar só onde leva a algo útil (o menu lateral já leva ao Início)
          currentPath.startsWith('/funil') && activeFunnelId
            ? () => navigateTo('/funil')
            : currentPath.split('/').filter(Boolean).length > 1
            ? () => navigateTo('/' + currentPath.split('/').filter(Boolean)[0])
            : null
        }
      />

      {/* Menu Lateral Retrátil (Overlay por cima da tela sem empurrar) */}
      <SidebarDrawer
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        currentRoute={currentPath}
        onNavigate={navigateTo}
        onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
        crmPermissions={crmPermissions}
        taskSummary={taskSummary}
        funnels={funnels}
      />

      {/* Roteador Visual Principal com Altura Fixada (Sem rolagem vertical da página inteira) */}
      <main className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {currentPath === '/' ? (
          <HomeDashboard
            funnels={funnels}
            leads={leads}
            onNavigate={navigateTo}
            crmPermissions={crmPermissions}
            userRole={user?.role}
          />
        ) : currentPath === '/radar' ? (
          <RadarView
            onConvertWorkshopToLead={handleConvertWorkshopToLead}
          />
        ) : currentPath.startsWith('/crm2') ? (
          // Decisão do Yago (07/12/2026): não há "CRM 2.0" separado; o endereço antigo abre a Central de Tarefas.
          <TasksCenterView />
        ) : currentPath.startsWith('/clientes') ? (
          <CustomersView />
        ) : currentPath === '/equipamentos' ? (
          <EquipmentsView />
        ) : currentPath.startsWith('/assinaturas') ? (
          <SubscriptionsView
            currentPath={currentPath}
            onNavigate={navigateTo}
            onNotificationsChanged={loadSubscriptionNotifications}
          />
        ) : currentPath === '/agenda' ? (
          <AgendaView onNavigate={navigateTo} crmPermissions={crmPermissions} />
        ) : currentPath === '/tarefas' ? (
          <TasksCenterView />
        ) : currentPath === '/tarefas-equipe' ? (
          <TeamTasksView onNavigate={navigateTo} />
        ) : currentPath.startsWith('/produtos') ? (
          <CatalogSalesView />
        ) : currentPath === '/equipe' ? (
          <TeamManagementView
            onOpenCreateModal={() => setIsCreateEmployeeOpen(true)}
          />
        ) : currentPath === '/agentes' ? (
          (typeof crmPermissions?.canAccessAI === 'boolean' ? crmPermissions.canAccessAI : String(user?.role || '').toLowerCase() === 'admin') ? (
            <AgentAgencyView
              runAgentInBackground={runAgentInBackground}
              agentJobsRunning={agentJobsRunning}
              pendingAgentResult={pendingAgentResult}
              onConsumePendingResult={() => setPendingAgentResult(null)}
            />
          ) : (
            <div className="p-8 text-center text-sm text-red-400 font-bold">
              Acesso restrito: apenas administradores podem acessar a Agência de Agentes IA.
            </div>
          )
        ) : currentPath.startsWith('/funil') && activeFunnel ? (
          <KanbanBoard
            funnel={activeFunnel}
            leads={leads}
            loading={loadingData}
            onMoveLeadStage={handleMoveLeadStage}
            onReorderStages={handleReorderStages}
            onBackToFunnels={() => navigateTo('/funil')}
            onOpenLeadModal={(lead) => {
              setEditingLead(lead);
              setIsLeadModalOpen(true);
            }}
            onOpenStageModal={(stage) => {
              setEditingStage(stage);
              setIsStageModalOpen(true);
            }}
            onOpenNewStageModal={() => {
              setEditingStage(null);
              setIsStageModalOpen(true);
            }}
            onOpenNewLeadModal={(stageId) => {
              setEditingLead(null);
              setLeadTargetStageId(stageId || '');
              setIsLeadModalOpen(true);
            }}
          />
        ) : (
          /* /funil (Lista com todos os funis) */
          <FunnelsListPage
            funnels={funnels}
            leads={leads}
            onSelectFunnel={(id) => navigateTo(`/funil?id=${id}`)}
            onOpenNewFunnelModal={() => {
              setEditingFunnel(null);
              setIsFunnelModalOpen(true);
            }}
            onOpenEditFunnelModal={(f) => {
              setEditingFunnel(f);
              setIsFunnelModalOpen(true);
            }}
          />
        )}
      </main>

      {/* Modais Compartilhados */}
      <LeadModal
        isOpen={isLeadModalOpen}
        onClose={() => {
          setIsLeadModalOpen(false);
          setEditingLead(null);
        }}
        onSave={handleSaveLead}
        onDelete={handleDeleteLead}
        lead={editingLead}
        stages={activeFunnel?.stages || funnels[0]?.stages || []}
        funnelId={activeFunnelId || funnels[0]?.id || ''}
        funnels={funnels}
        onOpenImport={() => {
          setIsLeadModalOpen(false);
          setEditingLead(null);
          setIsImportOpen(true);
        }}
        onTransferred={async (r) => {
          showNotification(r.mode === 'move' ? `Card movido para o funil ${r.to}.` : `Card duplicado no funil ${r.to}.`);
          setIsLeadModalOpen(false);
          setEditingLead(null);
          await loadLeads(activeFunnelId);
        }}
      />

      <ImportSpreadsheetModal
        isOpen={isImportOpen}
        funnel={activeFunnel || funnels[0] || null}
        onClose={() => setIsImportOpen(false)}
        onImported={async (r) => {
          showNotification(`${r.created} ${r.created === 1 ? 'card importado' : 'cards importados'} da planilha.`);
          await loadLeads(activeFunnelId);
        }}
      />

      <FunnelModal
        isOpen={isFunnelModalOpen}
        onClose={() => {
          setIsFunnelModalOpen(false);
          setEditingFunnel(null);
        }}
        onSave={handleSaveFunnel}
        onDelete={handleDeleteFunnel}
        funnel={editingFunnel}
      />

      <StageModal
        isOpen={isStageModalOpen}
        onClose={() => {
          setIsStageModalOpen(false);
          setEditingStage(null);
        }}
        onSave={handleSaveStage}
        onDelete={handleDeleteStage}
        stage={editingStage}
        allStages={activeFunnel?.stages || []}
        funnelId={activeFunnelId}
      />

      {/* Modal de Cadastro de Novo Funcionário (com olho para ver a senha digitada) */}
      <CreateEmployeeModal
        isOpen={isCreateEmployeeOpen}
        onClose={() => setIsCreateEmployeeOpen(false)}
        onSaved={() => {
          showNotification('Novo funcionário cadastrado com sucesso!');
        }}
      />

      {/* Modal de Configuração da Conta & Troca de Senha */}
      <AccountSettingsModal
        isOpen={isAccountSettingsOpen}
        onClose={() => setIsAccountSettingsOpen(false)}
      />

      {/* Modal Obrigatório para Usuário com Senha Inicial / Temporária */}
      <ForceChangePasswordModal
        isOpen={Boolean(user?.mustChangePassword)}
      />

      {/* Indicador de Agente IA rodando em background + Toast Clicável */}
      {(agentJobsRunning.length > 0 || agentToast) && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {agentJobsRunning.map((j) => (
            <div
              key={j.jobId}
              className="px-4 py-2.5 rounded-xl bg-slate-900 border border-amber-500/40 text-amber-300 text-xs font-bold shadow-xl flex items-center gap-2"
            >
              <Loader2 className="w-4 h-4 animate-spin text-amber-500 shrink-0" />
              <span>Executando {j.agentName} em segundo plano...</span>
            </div>
          ))}
          {agentToast && (
            <div
              onClick={() => {
                setPendingAgentResult(agentToast.resultObj);
                setAgentToast(null);
                navigateTo('/agentes');
              }}
              className={`px-4 py-3 rounded-xl border text-xs font-bold shadow-2xl cursor-pointer transition hover:scale-[1.01] flex items-center justify-between gap-3 ${
                agentToast.type === 'error'
                  ? 'bg-slate-900 border-red-500/50 text-red-300'
                  : 'bg-slate-900 border-emerald-500/50 text-emerald-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {agentToast.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                ) : (
                  <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>{agentToast.message}</span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAgentToast(null);
                }}
                className="text-slate-400 hover:text-white px-1"
              >
                ×
              </button>
            </div>
          )}
        </div>
      )}
      <GlobalSearchModal
        isOpen={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        onNavigate={navigateTo}
        onSelectCustomer={() => navigateTo('/clientes')}
      />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <CRMContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
