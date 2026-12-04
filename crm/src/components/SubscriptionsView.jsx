import React, { useState, useEffect, useCallback } from 'react';
import {
  Crown, Plus, Search, Bell, AlertTriangle, CheckCircle2, Clock,
  DollarSign, RefreshCw, X, Settings2
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import SubscriptionPlansModal from './SubscriptionPlansModal';
import SubscriptionWizardModal from './SubscriptionWizardModal';
import SubscriptionDetailView from './SubscriptionDetailView';

const STATUS_FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'active', label: 'Ativas' },
  { id: 'inactive', label: 'Inativas' },
  { id: 'near_due', label: 'Próx. vencimento' },
  { id: 'in_renewal', label: 'Em renovação' },
  { id: 'cancelled', label: 'Canceladas' },
  { id: 'overdue', label: 'Inadimplentes' },
];

const STATUS_BADGE = {
  active: { label: 'Ativa', cls: 'bg-[#00D69A]/15 text-[#00D69A]' },
  in_renewal: { label: 'Em Renovação', cls: 'bg-[#FFB900]/15 text-[#FFB900]' },
  suspended: { label: 'Suspensa', cls: 'bg-slate-500/20 text-slate-300' },
  overdue: { label: 'Inadimplente', cls: 'bg-[#F04455]/15 text-[#F04455]' },
  cancelled: { label: 'Cancelada', cls: 'bg-[#F04455]/15 text-[#F04455]' },
  draft: { label: 'Rascunho', cls: 'bg-slate-500/20 text-slate-400' },
};

export default function SubscriptionsView({ currentPath = '/assinaturas', onNavigate, onNotificationsChanged }) {
  const { API_BASE_URL, getAuthHeaders, user } = useAuth();
  const { isDark } = useTheme();
  const userRole = String(user?.role || '').toLowerCase();
  const [perms, setPerms] = useState({
    canManageContracts: userRole !== 'tecnico',
    canManagePlans: userRole !== 'tecnico',
    canAccessFinancial: userRole !== 'tecnico',
    canAccessTechnical: userRole !== 'administrativo' && userRole !== 'financeiro',
  });

  const [items, setItems] = useState([]);
  const [stats, setStats] = useState({ totalCount: 0, activeCount: 0, activePercent: 0, inRenewalCount: 0, monthlyRevenue: 0 });
  const [plans, setPlans] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('all');
  const [showPlansModal, setShowPlansModal] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        search,
        status: statusFilter,
        planId: planFilter,
        period: periodFilter,
        _t: String(Date.now()),
      });
      const [sRes, pRes, nRes] = await Promise.all([
        fetch(`${API_BASE_URL}/crm/subscriptions?${qs.toString()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/subscriptions/plans?includeInactive=true`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/subscriptions/notifications`, { headers: getAuthHeaders() }),
      ]);
      const [sData, pData, nData] = await Promise.all([sRes.json(), pRes.json(), nRes.json()]);
      if (sData.success) {
        setItems(sData.data?.items || []);
        setStats(sData.data?.stats || { totalCount: 0, activeCount: 0, activePercent: 0, inRenewalCount: 0, monthlyRevenue: 0 });
        if (sData.data?.permissions) setPerms(sData.data.permissions);
      }
      if (pData.success) setPlans(pData.data || []);
      if (nData.success) setNotifications(nData.data || []);
    } catch (_) {} finally {
      setLoading(false);
    }
  }, [API_BASE_URL, getAuthHeaders, search, statusFilter, planFilter, periodFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const dismissBannerAlert = async (notifId) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notifId));
    try {
      await fetch(`${API_BASE_URL}/crm/subscriptions/notifications/${notifId}/dismiss`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (onNotificationsChanged) onNotificationsChanged();
    } catch (_) {}
  };

  // Subrotas: /assinaturas/nova | /assinaturas/:id | /assinaturas/:id/editar
  const parts = currentPath.split('?')[0].split('/').filter(Boolean);
  const subIdParam = parts[1] && parts[1] !== 'nova' ? parts[1] : null;
  const isEditMode = parts[2] === 'editar';
  const isWizardOpen = parts[1] === 'nova';

  if (subIdParam) {
    return (
      <SubscriptionDetailView
        subscriptionId={subIdParam}
        initialEditMode={isEditMode}
        plans={plans}
        onBack={() => onNavigate('/assinaturas')}
        onChanged={() => {
          loadAll();
          if (onNotificationsChanged) onNotificationsChanged();
        }}
      />
    );
  }

  const cardBg = isDark ? 'bg-[#15182F] border-[#292D49]' : 'bg-white border-slate-200';
  const inputBg = isDark ? 'bg-[#080914] border-[#292D49] text-white' : 'bg-slate-50 border-slate-200 text-slate-900';
  const topAlert = notifications[0] || null;

  return (
    <div className={`h-full overflow-y-auto ${isDark ? 'bg-[#080914] text-[#F4F5FC]' : 'bg-slate-50 text-slate-900'}`}>
      <div className="max-w-7xl mx-auto p-4 sm:p-6 pb-16 space-y-5">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFB900]/15 border border-[#FFB900]/30 flex items-center justify-center">
              <Crown className="w-5 h-5 text-[#FFB900]" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight">Assinaturas</h1>
              <p className="text-xs text-[#A0A7C0]">Gerencie os planos de manutenção dos seus clientes.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#A0A7C0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, CNPJ, equip., contrato..."
                className={`w-full pl-8 pr-3 py-2 rounded-xl border text-xs ${inputBg}`}
              />
            </div>
            {perms.canManageContracts && (
              <>
                <button
                  type="button"
                  onClick={() => setShowPlansModal(true)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${isDark ? 'bg-[#15182F] border-[#292D49] text-[#F4F5FC] hover:bg-[#1B1F39]' : 'bg-white border-slate-200'}`}
                >
                  <Settings2 className="w-3.5 h-3.5" /> Planos
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/assinaturas/nova')}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-[#FFB900] text-[#080914] hover:brightness-110 flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Nova Assinatura
                </button>
              </>
            )}
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <div className="text-[11px] font-bold uppercase text-[#A0A7C0]">Total de Assinaturas</div>
            <div className="text-2xl font-black mt-1">{stats.totalCount}</div>
          </div>
          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <div className="text-[11px] font-bold uppercase text-[#A0A7C0]">Assinaturas Ativas</div>
            <div className="text-2xl font-black mt-1 text-[#00D69A]">
              {stats.activeCount} <span className="text-xs font-bold text-[#A0A7C0]">— {stats.activePercent}%</span>
            </div>
          </div>
          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <div className="text-[11px] font-bold uppercase text-[#A0A7C0]">Em Renovação</div>
            <div className="text-2xl font-black mt-1 text-[#FFB900]">{stats.inRenewalCount}</div>
          </div>
          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <div className="text-[11px] font-bold uppercase text-[#A0A7C0]">Receita Mensal</div>
            <div className="text-2xl font-black mt-1 text-[#168BFF]">
              {!perms.canAccessFinancial ? 'Restrito' : `R$ ${Number(stats.monthlyRevenue || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
            </div>
          </div>
        </div>

        {/* Alerta Global de Visita Próxima / Atrasada (oculto para perfil estritamente administrativo/financeiro) */}
        {perms.canAccessTechnical && topAlert && (
          <div className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            topAlert.alert_level === 'overdue'
              ? 'bg-[#F04455]/15 border-[#F04455]/40 text-[#F04455]'
              : 'bg-[#FFB900]/15 border-[#FFB900]/40 text-[#FFB900]'
          }`}>
            <div className="flex items-start gap-2.5 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-black">{topAlert.title}</div>
                <div className={isDark ? 'text-[#F4F5FC]/90' : 'text-slate-800'}>{topAlert.message}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate(`/assinaturas/${topAlert.subscription_id}`)}
                className="px-3 py-1.5 rounded-xl text-xs font-black bg-[#FFB900] text-[#080914] cursor-pointer"
              >
                Ver detalhes
              </button>
              <button
                type="button"
                onClick={() => dismissBannerAlert(topAlert.id)}
                className="p-1.5 rounded-xl hover:bg-black/20 cursor-pointer"
                title="Dispensar alerta"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Filtros */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                  statusFilter === f.id ? 'bg-[#FFB900] text-[#080914]' : `${cardBg} text-[#A0A7C0] hover:text-white border`
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <select value={planFilter} onChange={(e) => setPlanFilter(e.target.value)} className={`px-3 py-1.5 rounded-xl border ${inputBg}`}>
              <option value="all">Todos os planos</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value)} className={`px-3 py-1.5 rounded-xl border ${inputBg}`}>
              <option value="all">Qualquer vencimento</option>
              <option value="7">Próx. 7 dias</option>
              <option value="30">Próx. 30 dias</option>
            </select>
          </div>
        </div>

        {/* Tabela Desktop */}
        <div className={`hidden md:block rounded-2xl border overflow-hidden ${cardBg}`}>
          <table className="w-full text-left text-xs">
            <thead className="bg-[#111329] text-[#A0A7C0]">
              <tr>
                <th className="p-3.5">Cliente</th>
                <th className="p-3.5">Plano</th>
                <th className="p-3.5">Equipamentos</th>
                <th className="p-3.5">Valor Mensal</th>
                <th className="p-3.5">Próx. Vencimento</th>
                <th className="p-3.5">Próxima Visita</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#292D49]/50">
              {items.map((item) => {
                const st = STATUS_BADGE[item.status] || STATUS_BADGE.active;
                const eqNames = (item.equipments_list || []).map((e) => e.model).join(' + ');
                const isOverdueVisit = item.next_visit_alert === 'overdue';
                return (
                  <tr
                    key={item.id}
                    onClick={() => onNavigate(`/assinaturas/${item.id}`)}
                    className="cursor-pointer hover:bg-[#1B1F39]/60 transition"
                  >
                    <td className="p-3.5">
                      <div className="font-black flex items-center gap-1.5">
                        {item.next_visit_date && (
                          <Bell className={`w-3.5 h-3.5 shrink-0 ${isOverdueVisit ? 'text-[#F04455]' : 'text-[#FFB900]'}`} />
                        )}
                        <span>{item.customer_fantasy || item.customer_name}</span>
                      </div>
                      <div className="text-[11px] text-[#A0A7C0]">{item.contract_code} · {item.customer_cnpj || item.customer_cpf || '-'}</div>
                    </td>
                    <td className="p-3.5 font-bold">{item.plan_name || 'Personalizado'}</td>
                    <td className="p-3.5 max-w-[200px] truncate" title={eqNames}>
                      {eqNames || `${item.equipment_count || 0} equip.`}
                    </td>
                    <td className="p-3.5 font-black text-[#FFB900]">
                      {!perms.canAccessFinancial ? 'Restrito' : `R$ ${Number(item.monthly_value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                    </td>
                    <td className="p-3.5 font-mono">{perms.canAccessFinancial && item.next_billing_date ? String(item.next_billing_date).slice(0, 10) : '-'}</td>
                    <td className="p-3.5">
                      {!perms.canAccessTechnical ? (
                        <span className="text-[#A0A7C0]">Área técnica</span>
                      ) : item.next_visit_date ? (
                        <span className={`font-bold ${isOverdueVisit ? 'text-[#F04455]' : 'text-[#FFB900]'}`}>
                          {new Date(item.next_visit_date).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
                        </span>
                      ) : (
                        <span className="text-[#A0A7C0]">Sem agenda</span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${st.cls}`}>{st.label}</span>
                    </td>
                    <td className="p-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/assinaturas/${item.id}`)}
                        className="px-2.5 py-1 rounded-lg bg-[#168BFF]/15 text-[#168BFF] font-bold cursor-pointer"
                      >
                        Abrir
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-[#A0A7C0]">
                    Nenhuma assinatura encontrada com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Cards Mobile */}
        <div className="md:hidden space-y-3">
          {items.map((item) => {
            const st = STATUS_BADGE[item.status] || STATUS_BADGE.active;
            return (
              <div
                key={item.id}
                onClick={() => onNavigate(`/assinaturas/${item.id}`)}
                className={`rounded-2xl border p-4 space-y-2 cursor-pointer ${cardBg}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-black text-sm">{item.customer_fantasy || item.customer_name}</div>
                    <div className="text-[11px] text-[#A0A7C0]">{item.plan_name || 'Personalizado'} · {item.contract_code}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${st.cls}`}>{st.label}</span>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="font-black text-[#FFB900]">
                    {!perms.canAccessFinancial ? 'Restrito' : `R$ ${Number(item.monthly_value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                  </span>
                  <span className="text-[#A0A7C0]">
                    {!perms.canAccessTechnical ? 'Área técnica' : (item.next_visit_date ? `Visita: ${new Date(item.next_visit_date).toLocaleDateString('pt-BR')}` : 'Sem visita')}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {showPlansModal && (
        <SubscriptionPlansModal
          plans={plans}
          onClose={() => setShowPlansModal(false)}
          onSaved={loadAll}
        />
      )}

      {isWizardOpen && (
        <SubscriptionWizardModal
          plans={plans.filter((p) => p.is_active)}
          onClose={() => onNavigate('/assinaturas')}
          onCreated={(created) => {
            loadAll();
            if (onNotificationsChanged) onNotificationsChanged();
            onNavigate(`/assinaturas/${created.id}`);
          }}
        />
      )}
    </div>
  );
}
