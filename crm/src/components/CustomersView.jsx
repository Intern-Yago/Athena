import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';
import { crmApiFetch } from '../utils/api';
import CustomerProfilePage from './CustomerProfilePage';
import CustomerInactivityModal from './CustomerInactivityModal';
import CustomerSlideOver from './CustomerSlideOver';
import CustomerMergeModal from './CustomerMergeModal';
import { useAuth } from '../context/AuthContext';
import { 
  GitMerge,
  Users, 
  Search, 
  LayoutGrid, 
  List, 
  Plus, 
  Building2, 
  Phone, 
  Mail, 
  MapPin, 
  Wrench, 
  CheckCircle2, 
  RefreshCw,
  X,
  MessageCircle,
  ExternalLink,
  ShieldCheck,
  Tag,
  Filter,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  UserX,
  UserCheck,
  ShieldAlert,
  Handshake,
  Store,
  Megaphone
} from 'lucide-react';

// Categorias organizadas em ordem alfabética (com 'all' no topo)
const CATEGORIES = [
  'all',
  'Auto Elétrica',
  'Borracharia / Pneus',
  'Concessionária / Outros',
  'Detail / Estética Automotiva',
  'Lanternagem e Pintura',
  'Mecânica Geral'
];

// Estágios organizados em ordem alfabética de rótulo (com 'all' no topo)
const STAGES = [
  { id: 'all', label: 'Todos os Status' },
  { id: 'cliente_ativo', label: 'Cliente Ativo', color: 'emerald' },
  { id: 'negociacao', label: 'Em Negociação', color: 'amber' },
  { id: 'ganho', label: 'Ganho / Parceria', color: 'emerald' },
  { id: 'lead', label: 'Lead / Prospecção', color: 'slate' },
  { id: 'contato', label: 'Primeiro Contato', color: 'sky' }
];

// Opções de Ordenação do Painel
const SORT_OPTIONS = [
  { id: 'name_asc', label: 'Nome (A → Z)' },
  { id: 'name_desc', label: 'Nome (Z → A)' },
  { id: 'date_desc', label: 'Data de Cadastro (Mais Recentes)' },
  { id: 'date_asc', label: 'Data de Cadastro (Mais Antigos)' }
];

// Filtro de Status de Inativação Comercial
const INACTIVITY_OPTIONS = [
  { id: 'all', label: 'Status: Todos' },
  { id: 'active', label: 'Apenas Ativos' },
  { id: 'inactive', label: 'Inativos (Geral)' },
  { id: 'distributor', label: 'Inativos • Distribuidores' },
  { id: 'campaign_eligible', label: 'Inativos • Campanhas OK' },
  { id: 'blocked', label: 'Inativos • Bloqueados' }
];

/**
 * Remove acentos, caracteres diacríticos e converte para minúsculas
 * para garantir busca insensível a acentuação (ex: 'alemao' encontra 'Alemão').
 */
const normalizeSearchText = (str) =>
  (str || '')
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * Sanitizadores seguros para parâmetros de URL (Proteção contra XSS e injeção)
 */
const sanitizePage = (val) => {
  const p = parseInt(val, 10);
  return Number.isInteger(p) && p > 0 ? p : 1;
};

const sanitizeSafeId = (val) => {
  if (!val || typeof val !== 'string') return '';
  const trimmed = val.trim();
  return /^[a-zA-Z0-9_-]{3,64}$/.test(trimmed) ? trimmed : '';
};

export default function CustomersView() {
  const { isDark } = useTheme();
  const { user: authUser } = useAuth() || {};
  const canMergeCustomers = ['admin', 'gestor'].includes(String(authUser?.role || '').toLowerCase());
  const [showMergeModal, setShowMergeModal] = useState(false);

  // Leitura e validação inicial de parâmetros seguros da URL
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialPage = useMemo(() => sanitizePage(initialParams.get('page')), [initialParams]);
  const initialSearch = useMemo(() => (initialParams.get('q') || initialParams.get('search') || '').slice(0, 100), [initialParams]);
  const initialId = useMemo(() => sanitizeSafeId(initialParams.get('id') || initialParams.get('clienteId')), [initialParams]);

  // Grade de Cards como padrão solicitado pelo usuário
  const [viewMode, setViewMode] = useState(() => (typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'lista' : 'grid')); // 'grid' ou 'lista'
  const [slideOverCustomer, setSlideOverCustomer] = useState(null);
  const [openColMenu, setOpenColMenu] = useState(null); // 'name' | 'abc' | 'origin' | 'city' | 'total'
  const [cityFilter, setCityFilter] = useState('all');

  // Fecha popover de coluna ao clicar fora ou apertar ESC
  useEffect(() => {
    if (!openColMenu) return;
    const onOutside = (e) => {
      if (!e.target.closest('[data-col-menu]')) setOpenColMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpenColMenu(null);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [openColMenu]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Filtros & Ordenação
  const [search, setSearch] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedStage, setSelectedStage] = useState('all');
  const [inactivityFilter, setInactivityFilter] = useState('all');
  const [abcFilter, setAbcFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [recencyFilter, setRecencyFilter] = useState('all');
  const [frequencyFilter, setFrequencyFilter] = useState('all');
  const [needFilter, setNeedFilter] = useState('all');
  const [acquisitionOriginFilter, setAcquisitionOriginFilter] = useState('all');

  // Aplica preset vindo do Painel Executivo (ex.: Carteira em risco >90d, Distribuição, Representação, Curva A, Origem)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('athena_crm_customers_preset');
      if (!raw) return;
      sessionStorage.removeItem('athena_crm_customers_preset');
      const preset = JSON.parse(raw);
      if (preset.abcFilter) setAbcFilter(preset.abcFilter);
      if (preset.originFilter) setOriginFilter(preset.originFilter);
      if (preset.recencyFilter) setRecencyFilter(preset.recencyFilter);
      if (preset.needFilter) setNeedFilter(preset.needFilter);
      if (preset.acquisitionOriginFilter) setAcquisitionOriginFilter(preset.acquisitionOriginFilter);
      if (preset.sortBy) setSortBy(preset.sortBy);
      setCurrentPage(1);
    } catch (_) {}
  }, []);

  const ORIGIN_BADGE_MAP = {
    google_ads: { label: 'Google Ads', cls: 'bg-blue-500/15 text-blue-400' },
    site_organico: { label: 'Site / Google', cls: 'bg-cyan-500/15 text-cyan-400' },
    meta_ads: { label: 'Meta Ads', cls: 'bg-fuchsia-500/15 text-fuchsia-400' },
    instagram_organico: { label: 'Instagram', cls: 'bg-pink-500/15 text-pink-400' },
    whatsapp_status: { label: 'Status WhatsApp', cls: 'bg-emerald-500/15 text-emerald-400' },
    indicacao: { label: 'Indicação', cls: 'bg-emerald-500/15 text-emerald-400' },
    equipe_externa: { label: 'Equipe Externa', cls: 'bg-violet-500/15 text-violet-400' },
    base_historica: { label: 'Base Histórica', cls: 'bg-slate-500/15 text-slate-400' },
    em_analise: { label: 'Origem: Em análise', cls: 'bg-amber-500/15 text-amber-400' },
  };
  const [sortBy, setSortBy] = useState('name_asc');
  const [inactivityModalCustomer, setInactivityModalCustomer] = useState(null);

  // Filtros Avançados por Equipamento & Modelo
  const [catalogOptions, setCatalogOptions] = useState([
    { category: 'Elevador', models: [] },
    { category: 'Scanner automotivo', models: [] },
    { category: 'Alinhamento', models: [] },
    { category: 'ATF (troca de fluido)', models: [] },
    { category: 'Recuperadora de gás', models: [] },
    { category: 'Troca de líquido de arrefecimento', models: [] }
  ]);
  const [equipmentFilters, setEquipmentFilters] = useState(() => {
    try {
      const saved = initialParams.get('eqFilters');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  });
  const [showEquipFilterBar, setShowEquipFilterBar] = useState(false);
  const [filterEquipType, setFilterEquipType] = useState('Elevador');
  const [filterEquipModel, setFilterEquipModel] = useState('');

  // Carrega opções de equipamentos do backend para autocompletar no filtro
  useEffect(() => {
    let isMounted = true;
    crmApiFetch('/crm/customer-equipment-options')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (isMounted && data && Array.isArray(data.data) && data.data.length > 0) {
          setCatalogOptions(data.data);
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  // Modelos disponíveis para o tipo de equipamento atualmente selecionado
  const selectedCatModels = useMemo(() => {
    const found = catalogOptions.find(
      c => c.category.toLowerCase() === filterEquipType.toLowerCase()
    );
    return Array.isArray(found?.models) ? found.models : [];
  }, [catalogOptions, filterEquipType]);

  const handleAddEquipmentFilter = () => {
    if (!filterEquipType && !filterEquipModel) return;
    const newFilter = {
      id: `ef_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      type: filterEquipType.trim(),
      model: filterEquipModel.trim()
    };
    setEquipmentFilters(prev => [...prev, newFilter]);
    setFilterEquipModel('');
  };

  const handleRemoveEquipmentFilter = (filterId) => {
    setEquipmentFilters(prev => prev.filter(f => f.id !== filterId));
  };

  // Paginação no Banco de Dados (PostgreSQL LIMIT/OFFSET)
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(48);
  const [totalCustomers, setTotalCustomers] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Debounce da busca textual para sincronização com o banco
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 280);
    return () => clearTimeout(timer);
  }, [search]);

  // Sempre que filtros ou ordenação mudam após o carregamento inicial, volta para a página 1
  const isInitialFilterMount = useRef(true);
  useEffect(() => {
    if (isInitialFilterMount.current) {
      isInitialFilterMount.current = false;
      return;
    }
    setCurrentPage(1);
  }, [selectedCategory, selectedStage, inactivityFilter, debouncedSearch, sortBy, pageSize, equipmentFilters]);

  // Modal de Detalhes (Ficha Completa)
  const [activeCustomer, setActiveCustomer] = useState(null);

  // Auto-carregamento do cliente caso informado com segurança na URL (?id=cust_xxx)
  useEffect(() => {
    if (initialId) {
      crmApiFetch(`/crm/customers/${initialId}?_t=${Date.now()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.data) {
            setActiveCustomer(data.data);
          }
        })
        .catch((err) => {
          console.warn('[CustomersView] Falha ao carregar cliente da URL:', err);
        });
    }
  }, [initialId]);

  // Sincronização segura da URL do navegador (sem recarregar a tela)
  useEffect(() => {
    try {
      const url = new URL(window.location.href);

      // Sincroniza ID do cliente ativo
      if (activeCustomer?.id && sanitizeSafeId(activeCustomer.id)) {
        url.searchParams.set('id', activeCustomer.id);
      } else {
        url.searchParams.delete('id');
        url.searchParams.delete('clienteId');
      }

      // Sincroniza Paginação
      if (currentPage > 1) {
        url.searchParams.set('page', String(currentPage));
      } else {
        url.searchParams.delete('page');
      }

      // Sincroniza Busca Textual
      if (debouncedSearch && debouncedSearch.trim()) {
        url.searchParams.set('q', debouncedSearch.trim());
      } else {
        url.searchParams.delete('q');
        url.searchParams.delete('search');
      }

      // Sincroniza Filtros de Equipamentos
      if (equipmentFilters.length > 0) {
        url.searchParams.set('eqFilters', JSON.stringify(equipmentFilters));
      } else {
        url.searchParams.delete('eqFilters');
      }

      const nextUrl = url.pathname + (url.search ? url.search : '');
      window.history.replaceState({}, '', nextUrl);
    } catch (_) {}
  }, [activeCustomer, currentPage, debouncedSearch, equipmentFilters]);

  // Modal de Cadastro Rápido de Novo Cliente
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newCustomerData, setNewCustomerData] = useState({
    name: '',
    fantasy_name: '',
    cpf: '',
    cnpj: '',
    phone: '',
    phone2: '',
    email: '',
    city: 'Brasília',
    state: 'DF',
    category: 'Mecânica Geral',
    pipeline_stage: 'cliente_ativo'
  });
  const [creating, setCreating] = useState(false);

  // Limpeza de cache legado com dados mock (ex: Ademilson) do navegador
  useEffect(() => {
    try {
      localStorage.removeItem('athena_crm_customers');
    } catch (_) {}
  }, []);

  // Carregar Clientes diretamente do PostgreSQL via API do Backend com Paginação Real
  const loadCustomers = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        page: String(currentPage),
        limit: String(pageSize),
        _t: String(Date.now())
      });
      if (debouncedSearch.trim()) params.append('search', debouncedSearch.trim());
      if (selectedCategory !== 'all') params.append('category', selectedCategory);
      if (selectedStage !== 'all') params.append('stage', selectedStage);
      if (inactivityFilter !== 'all') params.append('inactivityStatus', inactivityFilter);
      if (abcFilter !== 'all') params.append('abcClass', abcFilter);
      if (originFilter !== 'all') params.append('commercialOrigin', originFilter);
      if (priorityFilter !== 'all') params.append('priorityBand', priorityFilter);
      if (recencyFilter !== 'all') params.append('recencyBand', recencyFilter);
      if (frequencyFilter !== 'all') params.append('frequencyType', frequencyFilter);
      if (needFilter !== 'all') params.append('needType', needFilter);
      if (acquisitionOriginFilter !== 'all') params.append('acquisitionOrigin', acquisitionOriginFilter);
      if (sortBy) params.append('sortBy', sortBy);
      if (equipmentFilters.length > 0) params.append('equipmentFilters', JSON.stringify(equipmentFilters));

      const res = await crmApiFetch(`/crm/customers?${params.toString()}`);
      if (!res.ok) {
        throw new Error(`Servidor respondeu com status ${res.status}`);
      }
      const data = await res.json();
      setCustomers(Array.isArray(data.customers) ? data.customers : []);
      setTotalCustomers(typeof data.total === 'number' ? data.total : (data.customers?.length || 0));
      setTotalPages(typeof data.totalPages === 'number' ? Math.max(1, data.totalPages) : 1);
    } catch (err) {
      console.error('[CustomersView] Erro ao carregar clientes do PostgreSQL:', err);
      setErrorMsg('Não foi possível conectar ao banco de dados no momento.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [selectedCategory, selectedStage, inactivityFilter, abcFilter, originFilter, priorityFilter, recencyFilter, frequencyFilter, needFilter, acquisitionOriginFilter, debouncedSearch, sortBy, currentPage, pageSize, equipmentFilters]);

  // Filtragem responsiva instantânea em memória e ordenação flexível
  const filteredCustomers = useMemo(() => {
    const q = normalizeSearchText(search);
    const cleanDigits = (search || '').replace(/\D/g, '');

    const filtered = customers.filter(c => {
      // Filtro de Categoria
      if (selectedCategory !== 'all' && c.category !== selectedCategory) {
        return false;
      }
      // Filtro de Status / Estágio
      if (selectedStage !== 'all') {
        const stage = c.pipeline_stage || 'lead';
        if (stage !== selectedStage) return false;
      }
      // Filtro de Status de Inativação Comercial
      if (inactivityFilter === 'active' && c.is_inactive) {
        return false;
      }
      if (inactivityFilter === 'inactive' && !c.is_inactive) {
        return false;
      }
      if (inactivityFilter === 'distributor' && (!c.is_inactive || c.inactivity_reason !== 'distribuidor')) {
        return false;
      }
      if (inactivityFilter === 'blocked' && (!c.is_inactive || c.inactivity_reason !== 'bloqueado')) {
        return false;
      }
      if (inactivityFilter === 'campaign_eligible' && (!c.is_inactive || !c.allow_marketing_campaigns)) {
        return false;
      }
      // Busca Textual Accent-Insensitive
      if (q) {
        const matchName = normalizeSearchText(c.name).includes(q);
        const matchFantasy = normalizeSearchText(c.fantasy_name).includes(q);
        const matchEmail = normalizeSearchText(c.email).includes(q);
        const matchPhone = cleanDigits && (
          (c.phone || '').replace(/\D/g, '').includes(cleanDigits) ||
          (c.phone2 || '').replace(/\D/g, '').includes(cleanDigits)
        );
        const matchDoc = cleanDigits && (
          (c.cnpj || c.cpf || '').replace(/\D/g, '').includes(cleanDigits)
        );
        const matchCity = normalizeSearchText(c.city).includes(q);
        const matchNotes = normalizeSearchText(c.notes).includes(q);
        if (!matchName && !matchFantasy && !matchEmail && !matchPhone && !matchDoc && !matchCity && !matchNotes) {
          return false;
        }
      }

      // Filtros por Equipamentos & Modelos (Interseção AND: cliente deve possuir todos os critérios configurados)
      if (equipmentFilters.length > 0) {
        const cEquips = Array.isArray(c.equipments) ? c.equipments : [];
        const matchesAllEquipFilters = equipmentFilters.every(ef => {
          const targetType = normalizeSearchText(ef.type || '');
          const targetModel = normalizeSearchText(ef.model || '');
          if (!targetType && !targetModel) return true;

          return cEquips.some(eq => {
            if (typeof eq === 'string') {
              const norm = normalizeSearchText(eq);
              const mType = !targetType || norm.includes(targetType);
              const mModel = !targetModel || norm.includes(targetModel);
              return mType && mModel;
            }
            if (typeof eq === 'object' && eq !== null) {
              const eqType = normalizeSearchText(eq.type || '');
              const eqModel = normalizeSearchText(eq.model || '');
              const mType = !targetType || eqType.includes(targetType);
              const mModel = !targetModel || eqModel.includes(targetModel);
              return mType && mModel;
            }
            return false;
          });
        });

        if (!matchesAllEquipFilters) return false;
      }

      return true;
    });

    // Ordenação (Alfabética ou por Data de Cadastro)
    return [...filtered].sort((a, b) => {
      if (sortBy === 'name_asc') {
        const nameA = (a.fantasy_name || a.name || '').trim();
        const nameB = (b.fantasy_name || b.name || '').trim();
        return nameA.localeCompare(nameB, 'pt-BR', { sensitivity: 'base' });
      }
      if (sortBy === 'name_desc') {
        const nameA = (a.fantasy_name || a.name || '').trim();
        const nameB = (b.fantasy_name || b.name || '').trim();
        return nameB.localeCompare(nameA, 'pt-BR', { sensitivity: 'base' });
      }
      if (sortBy === 'date_asc') {
        const dateA = new Date(a.created_at || a.updated_at || 0).getTime();
        const dateB = new Date(b.created_at || b.updated_at || 0).getTime();
        return dateA - dateB;
      }
      // date_desc (padrão para novidades)
      const dateA = new Date(a.created_at || a.updated_at || 0).getTime();
      const dateB = new Date(b.created_at || b.updated_at || 0).getTime();
      return dateB - dateA;
    });
  }, [customers, search, selectedCategory, selectedStage, inactivityFilter, sortBy, equipmentFilters]);

  // Abrir detalhes completos com busca de filiais e histórico
  const handleOpenDetails = async (cust) => {
    try {
      const res = await crmApiFetch(`/crm/customers/${cust.id}?_t=${Date.now()}`);
      if (res.ok) {
        const full = await res.json();
        setActiveCustomer(full.data || cust);
      } else {
        setActiveCustomer(cust);
      }
    } catch (_) {
      setActiveCustomer(cust);
    }
  };

  // Criar Novo Cliente diretamente no Banco PostgreSQL
  const handleCreateCustomer = async (e) => {
    e.preventDefault();
    if (!newCustomerData.name.trim()) return;
    setCreating(true);

    try {
      const res = await crmApiFetch('/crm/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newCustomerData)
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Erro HTTP ${res.status}`);
      }

      setShowCreateModal(false);
      setNewCustomerData({
        name: '',
        fantasy_name: '',
        cpf: '',
        cnpj: '',
        phone: '',
        phone2: '',
        email: '',
        city: 'Brasília',
        state: 'DF',
        category: 'Mecânica Geral',
        pipeline_stage: 'cliente_ativo'
      });
      await loadCustomers();
    } catch (err) {
      alert(`Falha ao salvar cliente no banco: ${err.message}`);
    } finally {
      setCreating(false);
    }
  };

  // Cores dinâmicas para avatar inicial
  const getAvatarColor = (name = '') => {
    const colors = [
      'from-amber-500 to-orange-600',
      'from-emerald-500 to-teal-600',
      'from-blue-500 to-indigo-600',
      'from-purple-500 to-pink-600',
      'from-cyan-500 to-blue-600'
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  };

  const getInitials = (name = '') => {
    const parts = name.trim().split(/\s+/);
    if (parts.length === 0 || !parts[0]) return 'C';
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  // Se houver um cliente selecionado, exibe a página dedicada completa (sem popup)
  if (activeCustomer) {
    return (
      <CustomerProfilePage
        customer={activeCustomer}
        onBack={() => setActiveCustomer(null)}
        onCustomerUpdated={(updated) => {
          setActiveCustomer(updated);
          loadCustomers();
        }}
      />
    );
  }

  return (
    <div className={`flex-1 flex flex-col h-full overflow-hidden select-none ${
      isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-800'
    }`}>
      {/* Top Header da Página de Clientes */}
      <div className={`px-4 sm:px-6 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${
        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
      }`}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500 font-bold shadow-xs">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className={`font-black text-base sm:text-lg tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
                Base Central de Clientes
              </h1>
              <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold border ${
                isDark ? 'bg-slate-800/80 border-slate-700 text-amber-400' : 'bg-amber-50 border-amber-200 text-amber-700'
              }`}>
                {totalCustomers} {totalCustomers === 1 ? 'cliente' : 'clientes'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Visualização individual por cards com telefones, WhatsApp, documentos e histórico
            </p>
          </div>
        </div>

        {/* Alternador de Visualização (Grade de Cards vs Tabela) & Botão Novo Cliente */}
        <div className="flex items-center gap-2.5">
          <div className={`flex items-center p-1 rounded-xl border ${
            isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Grade de Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('lista')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                viewMode === 'lista'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Tabela</span>
            </button>
          </div>

          {canMergeCustomers && (
            <button
              type="button"
              onClick={() => setShowMergeModal(true)}
              title="Juntar cadastros repetidos do mesmo cliente"
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <GitMerge className="w-3.5 h-3.5" />
              <span>Unificar cadastros</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 transition cursor-pointer shadow-sm shadow-amber-500/20"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Cliente</span>
          </button>
        </div>
      </div>

      {/* Barra de Filtros e Busca em Tempo Real */}
      <div className={`px-4 sm:px-6 py-2.5 border-b flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shrink-0 ${
        isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
      }`}>
        {/* Campo de Busca Universal */}
        <div className="relative flex-1 min-w-[260px] max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por Nome, Fantasia, CPF, CNPJ, Tel ou Email..."
            className={`w-full pl-9 pr-8 py-1.5 text-xs rounded-xl border transition outline-none ${
              isDark 
                ? 'bg-slate-950 border-slate-800 text-white placeholder-slate-500 focus:border-amber-500' 
                : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-amber-500'
            }`}
          />
          {search && (
            <button 
              type="button" 
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filtros de Categoria & Status (mantém sempre acessíveis; na Tabela evita ficar preso sem limpar) */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {(abcFilter !== 'all' || originFilter !== 'all' || priorityFilter !== 'all' || recencyFilter !== 'all' || frequencyFilter !== 'all' || needFilter !== 'all' || acquisitionOriginFilter !== 'all' || cityFilter !== 'all' || selectedCategory !== 'all' || selectedStage !== 'all' || inactivityFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setAbcFilter('all');
                setOriginFilter('all');
                setPriorityFilter('all');
                setRecencyFilter('all');
                setFrequencyFilter('all');
                setNeedFilter('all');
                setAcquisitionOriginFilter('all');
                setCityFilter('all');
                setSelectedCategory('all');
                setSelectedStage('all');
                setInactivityFilter('all');
                setCurrentPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25 shrink-0 cursor-pointer"
            >
              Limpar filtros
            </button>
          )}
          <div className="flex items-center gap-1.5 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                selectedCategory !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark 
                    ? 'bg-slate-950 border-slate-800 text-slate-300' 
                    : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Todas as Categorias</option>
              {CATEGORIES.filter(c => c !== 'all').map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={abcFilter}
              onChange={(e) => { setAbcFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                abcFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Curva ABC</option>
              <option value="A">Curva A</option>
              <option value="B">Curva B</option>
              <option value="C">Curva C</option>
            </select>
            <select
              value={originFilter}
              onChange={(e) => { setOriginFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                originFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Origem</option>
              <option value="distribuicao">Distribuição</option>
              <option value="representacao">Representação</option>
              <option value="ambos">Ambos</option>
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => { setPriorityFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                priorityFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Prioridade</option>
              <option value="P0">P0 (Crítico)</option>
              <option value="P1">P1 (A Recorrente &gt;90d)</option>
              <option value="P2">P2 (A / Alto Valor &gt;90d)</option>
              <option value="P3">P3 (Antigos &gt;90d)</option>
              <option value="P4">P4 (Recentes)</option>
            </select>
            <select
              value={recencyFilter}
              onChange={(e) => { setRecencyFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                recencyFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Recência</option>
              <option value="0-30">0–30 dias</option>
              <option value="31-90">31–90 dias</option>
              <option value="90+">Mais de 90 dias</option>
              <option value="91-180">91–180 dias</option>
              <option value="181-365">181–365 dias</option>
              <option value="366+">366+ dias</option>
            </select>
            <select
              value={frequencyFilter}
              onChange={(e) => { setFrequencyFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                frequencyFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Frequência</option>
              <option value="recorrente">Recorrente (2+)</option>
              <option value="unica">Compra única (1)</option>
            </select>
            <select
              value={needFilter}
              onChange={(e) => { setNeedFilter(e.target.value); setCurrentPage(1); }}
              aria-label="Necessidade"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                needFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Necessidade</option>
              <option value="com_necessidade">Com necessidade em aberto</option>
              <option value="sem_necessidade">Sem necessidade mapeada</option>
            </select>
            <select
              value={acquisitionOriginFilter}
              onChange={(e) => { setAcquisitionOriginFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                acquisitionOriginFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Canal de Origem</option>
              <option value="em_analise">Em análise</option>
              <option value="google_ads">Google Ads</option>
              <option value="site_organico">Site / Google Orgânico</option>
              <option value="meta_ads">Meta Ads</option>
              <option value="instagram_organico">Instagram Orgânico</option>
              <option value="whatsapp_status">Status do WhatsApp</option>
              <option value="indicacao">Indicação</option>
              <option value="equipe_externa">Equipe Externa</option>
              <option value="base_historica">Base Histórica</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={selectedStage}
              onChange={(e) => setSelectedStage(e.target.value)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                selectedStage !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark 
                    ? 'bg-slate-950 border-slate-800 text-slate-300' 
                    : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              {STAGES.map(stg => (
                <option key={stg.id} value={stg.id}>{stg.label}</option>
              ))}
            </select>
          </div>

          {/* Filtro de Atividade / Inativação Comercial */}
          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={abcFilter}
              onChange={(e) => { setAbcFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                abcFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Curva ABC</option>
              <option value="A">Curva A</option>
              <option value="B">Curva B</option>
              <option value="C">Curva C</option>
            </select>
            <select
              value={originFilter}
              onChange={(e) => { setOriginFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                originFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Origem</option>
              <option value="distribuicao">Distribuição</option>
              <option value="representacao">Representação</option>
              <option value="ambos">Ambos</option>
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => { setPriorityFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                priorityFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Prioridade</option>
              <option value="P0">P0 (Crítico)</option>
              <option value="P1">P1 (A Recorrente &gt;90d)</option>
              <option value="P2">P2 (A / Alto Valor &gt;90d)</option>
              <option value="P3">P3 (Antigos &gt;90d)</option>
              <option value="P4">P4 (Recentes)</option>
            </select>
            <select
              value={recencyFilter}
              onChange={(e) => { setRecencyFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                recencyFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Recência</option>
              <option value="0-30">0–30 dias</option>
              <option value="31-90">31–90 dias</option>
              <option value="90+">Mais de 90 dias</option>
              <option value="91-180">91–180 dias</option>
              <option value="181-365">181–365 dias</option>
              <option value="366+">366+ dias</option>
            </select>
            <select
              value={frequencyFilter}
              onChange={(e) => { setFrequencyFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                frequencyFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Frequência</option>
              <option value="recorrente">Recorrente (2+)</option>
              <option value="unica">Compra única (1)</option>
            </select>
            <select
              value={needFilter}
              onChange={(e) => { setNeedFilter(e.target.value); setCurrentPage(1); }}
              aria-label="Necessidade"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                needFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Necessidade</option>
              <option value="com_necessidade">Com necessidade em aberto</option>
              <option value="sem_necessidade">Sem necessidade mapeada</option>
            </select>
            <select
              value={acquisitionOriginFilter}
              onChange={(e) => { setAcquisitionOriginFilter(e.target.value); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                acquisitionOriginFilter !== 'all'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <option value="all">Canal de Origem</option>
              <option value="em_analise">Em análise</option>
              <option value="google_ads">Google Ads</option>
              <option value="site_organico">Site / Google Orgânico</option>
              <option value="meta_ads">Meta Ads</option>
              <option value="instagram_organico">Instagram Orgânico</option>
              <option value="whatsapp_status">Status do WhatsApp</option>
              <option value="indicacao">Indicação</option>
              <option value="equipe_externa">Equipe Externa</option>
              <option value="base_historica">Base Histórica</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={inactivityFilter}
              onChange={(e) => setInactivityFilter(e.target.value)}
              title="Filtrar por Status de Atividade (Ativos, Inativos, Distribuidores, Bloqueados)"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                inactivityFilter !== 'all'
                  ? (inactivityFilter === 'blocked' 
                      ? 'bg-rose-500/15 border-rose-500/50 text-rose-400 font-extrabold'
                      : inactivityFilter === 'distributor'
                        ? 'bg-sky-500/15 border-sky-500/50 text-sky-400 font-extrabold'
                        : 'bg-amber-500/10 border-amber-500/40 text-amber-500 font-extrabold')
                  : isDark 
                    ? 'bg-slate-950 border-slate-800 text-slate-300' 
                    : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              {INACTIVITY_OPTIONS.map(opt => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
          </div>

          {/* Ordenação Alfabética e Temporal */}
          <div className="flex items-center gap-1.5 shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              title="Ordenar lista de clientes"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                sortBy !== 'name_asc'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : isDark 
                    ? 'bg-slate-950 border-slate-800 text-slate-300' 
                    : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              {SORT_OPTIONS.map(opt => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
          </div>

          {/* Botão de Filtro por Equipamento */}
          <button
            type="button"
            onClick={() => setShowEquipFilterBar(!showEquipFilterBar)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
              equipmentFilters.length > 0 || showEquipFilterBar
                ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs font-black'
                : isDark 
                  ? 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700' 
                  : 'bg-slate-50 border-slate-300 text-slate-700 hover:text-slate-900 hover:border-slate-400'
            }`}
            title="Filtrar clientes por máquinas instaladas e modelos específicos"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Equipamentos</span>
            {equipmentFilters.length > 0 && (
              <span className="w-4 h-4 rounded-full bg-slate-950 text-amber-400 text-[10px] font-black flex items-center justify-center">
                {equipmentFilters.length}
              </span>
            )}
          </button>

          {(search || selectedCategory !== 'all' || selectedStage !== 'all' || inactivityFilter !== 'all' || sortBy !== 'name_asc' || equipmentFilters.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedCategory('all');
                setSelectedStage('all');
                setInactivityFilter('all');
                setSortBy('name_asc');
                setEquipmentFilters([]);
              }}
              className="text-[11px] font-bold text-amber-500 hover:underline px-2 py-1 cursor-pointer shrink-0"
            >
              Limpar Filtros
            </button>
          )}
        </div>
      </div>

      {/* Barra Expansível de Filtro por Equipamento & Modelo */}
      {(showEquipFilterBar || equipmentFilters.length > 0) && (
        <div className={`px-4 sm:px-6 py-3 border-b flex flex-col gap-2.5 transition animate-in fade-in shrink-0 ${
          isDark ? 'bg-slate-900/40 border-slate-800' : 'bg-slate-100/70 border-slate-200'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5" />
                Filtrar por Máquinas & Modelos
              </span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                (Combine múltiplos equipamentos: ex: Elevador geral + Scanner eaata90)
              </span>
            </div>

            {equipmentFilters.length > 0 && (
              <button
                type="button"
                onClick={() => setEquipmentFilters([])}
                className="text-[11px] font-bold text-rose-400 hover:underline cursor-pointer flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                <span>Limpar Critérios de Equipamento</span>
              </button>
            )}
          </div>

          {/* Form para adicionar critério de filtro */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-bold text-slate-400">Tipo:</label>
              <select
                value={filterEquipType}
                onChange={(e) => {
                  setFilterEquipType(e.target.value);
                  setFilterEquipModel('');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition outline-none cursor-pointer ${
                  isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-500' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                }`}
              >
                {catalogOptions.map(cat => (
                  <option key={cat.id || cat.category} value={cat.category}>{cat.category}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-sm">
              <label className="text-[11px] font-bold text-slate-400">Modelo:</label>
              <input
                type="text"
                list="crm-equip-models-datalist"
                value={filterEquipModel}
                onChange={(e) => setFilterEquipModel(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddEquipmentFilter(); } }}
                placeholder="Ex: eaata90, 4T... (deixe em branco para qualquer modelo)"
                className={`w-full px-3 py-1.5 rounded-xl text-xs border transition outline-none ${
                  isDark 
                    ? 'bg-slate-950 border-slate-800 text-white placeholder-slate-500 focus:border-amber-500' 
                    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-amber-500'
                }`}
              />
              <datalist id="crm-equip-models-datalist">
                {selectedCatModels.map((m, idx) => (
                  <option key={idx} value={m} />
                ))}
              </datalist>
            </div>

            <button
              type="button"
              onClick={handleAddEquipmentFilter}
              className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 transition cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar Critério</span>
            </button>
          </div>

          {/* Tags dos Filtros Ativos */}
          {equipmentFilters.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap pt-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ativos:</span>
              {equipmentFilters.map((ef) => (
                <span
                  key={ef.id}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold border ${
                    isDark ? 'bg-amber-500/10 text-amber-400 border-amber-500/30' : 'bg-amber-50 text-amber-900 border-amber-300'
                  }`}
                >
                  <Wrench className="w-3 h-3 text-amber-500" />
                  <span>{ef.type}</span>
                  {ef.model ? (
                    <span className="font-mono text-[11px] opacity-90">• Modelo: <strong>"{ef.model}"</strong></span>
                  ) : (
                    <span className="text-[10px] opacity-75">(Geral / Qualquer modelo)</span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveEquipmentFilter(ef.id)}
                    className="hover:text-rose-400 p-0.5 rounded cursor-pointer transition"
                    title="Remover filtro"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <span className="text-[11px] text-slate-400 ml-1">
                • {filteredCustomers.length} {filteredCustomers.length === 1 ? 'cliente compatível' : 'clientes compatíveis'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Conteúdo Principal: GRADE DE CARDS OU TABELA */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 min-h-0">
        {loading && customers.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center gap-3 text-slate-400">
            <RefreshCw className="w-8 h-8 animate-spin text-amber-500" />
            <p className="text-sm font-semibold">Carregando clientes da base de dados PostgreSQL...</p>
          </div>
        ) : errorMsg && customers.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center gap-3 text-rose-400">
            <p className="text-sm font-bold">{errorMsg}</p>
            <button
              type="button"
              onClick={loadCustomers}
              className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold"
            >
              Tentar Novamente
            </button>
          </div>
        ) : filteredCustomers.length === 0 && viewMode === 'grid' ? (
          <div className="h-72 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Users className="w-12 h-12 opacity-30 text-amber-500" />
            <h3 className="text-base font-bold text-slate-300">Nenhum cliente encontrado</h3>
            <p className="text-xs text-slate-500 max-w-sm text-center">
              {search || selectedCategory !== 'all' || selectedStage !== 'all'
                ? 'Nenhum resultado corresponde aos filtros selecionados. Tente ajustar a busca.'
                : 'Sua base de clientes está pronta no PostgreSQL. Comece cadastrando o primeiro cliente.'}
            </p>
            {search || selectedCategory !== 'all' || selectedStage !== 'all' || sortBy !== 'name_asc' ? (
              <button
                type="button"
                onClick={() => { setSearch(''); setSelectedCategory('all'); setSelectedStage('all'); setSortBy('name_asc'); }}
                className="mt-2 px-3.5 py-1.5 rounded-xl bg-slate-800 text-amber-400 text-xs font-bold hover:bg-slate-700 cursor-pointer"
              >
                Limpar Filtros
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="mt-2 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 cursor-pointer"
              >
                Cadastrar Primeiro Cliente
              </button>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          /* ======================================================== */
          /* GRADE DE CARDS (VISUALIZAÇÃO PADRÃO SOLICITADA)          */
          /* ======================================================== */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredCustomers.map((cust) => {
              const cleanDigits = (cust.phone || '').replace(/\D/g, '');
              const doc = (cust.cnpj || cust.cpf || '').trim();
              const isCnpj = doc.replace(/\D/g, '').length > 11;
              const equipments = Array.isArray(cust.equipments) ? cust.equipments : [];

              return (
                <div
                  key={cust.id}
                  onClick={() => handleOpenDetails(cust)}
                  className={`group relative rounded-2xl border p-6 sm:p-7 transition-all duration-200 cursor-pointer flex flex-col justify-between ${
                    isDark
                      ? 'bg-slate-900/90 border-slate-800/80 hover:border-amber-500/50 hover:bg-slate-900 shadow-lg shadow-black/20'
                      : 'bg-white border-slate-200/90 hover:border-amber-500/50 hover:shadow-md'
                  }`}
                >
                  {/* Top do Card: Avatar, Nome e Botão de Status */}
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-xl bg-linear-to-br ${getAvatarColor(cust.name || '')} text-white font-black text-sm flex items-center justify-center shrink-0 shadow-xs`}>
                          {getInitials(cust.name || cust.fantasy_name || 'C')}
                        </div>
                        <div className="min-w-0">
                          <h3 className={`font-black text-xs sm:text-sm truncate leading-snug ${
                            isDark ? 'text-white group-hover:text-amber-400' : 'text-slate-900 group-hover:text-amber-600'
                          }`}>
                            {cust.name}
                          </h3>
                          {(cust.abc_class || cust.rfv_code || cust.priority_band || cust.acquisition_origin) && (
                            <div className="flex items-center gap-1 mt-1 flex-wrap">
                              {cust.abc_class && (
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                  cust.abc_class === 'A' ? 'bg-amber-500/20 text-amber-400'
                                    : cust.abc_class === 'B' ? 'bg-sky-500/15 text-sky-400'
                                    : 'bg-slate-500/20 text-slate-400'
                                }`}>
                                  Curva {cust.abc_class}
                                </span>
                              )}
                              {cust.rfv_code && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-500/15 text-indigo-400">
                                  RFV {cust.rfv_code}
                                </span>
                              )}
                              {cust.priority_band && (
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                  cust.priority_band === 'P0' ? 'bg-rose-500/20 text-rose-400'
                                    : cust.priority_band === 'P1' ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-400'
                                }`}>
                                  {cust.priority_band}
                                </span>
                              )}
                              {(() => {
                                const key = cust.acquisition_origin || 'em_analise';
                                const badge = ORIGIN_BADGE_MAP[key] || ORIGIN_BADGE_MAP.em_analise;
                                return (
                                  <span
                                    title={cust.acquisition_origin_detail || badge.label}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${badge.cls}`}
                                  >
                                    {badge.label}
                                  </span>
                                );
                              })()}
                            </div>
                          )}
                          {cust.fantasy_name && cust.fantasy_name !== cust.name ? (
                            <p className="text-[11px] font-bold text-amber-500 truncate flex items-center gap-1 mt-0.5">
                              <Building2 className="w-3 h-3 shrink-0" />
                              <span className="truncate">{cust.fantasy_name}</span>
                            </p>
                          ) : (
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {cust.city || 'Brasília'} • {cust.state || 'DF'}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Botão Rápido de Gestão de Status */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInactivityModalCustomer(cust);
                        }}
                        title={cust.is_inactive ? "Gerenciar inativação deste cliente" : "Marcar cliente como inativo"}
                        className={`p-1.5 rounded-lg border text-xs transition cursor-pointer shrink-0 ${
                          cust.is_inactive 
                            ? (cust.inactivity_reason === 'bloqueado' 
                                ? 'bg-rose-500/15 border-rose-500/40 text-rose-400 hover:bg-rose-500/25' 
                                : cust.inactivity_reason === 'distribuidor'
                                  ? 'bg-sky-500/15 border-sky-500/40 text-sky-400 hover:bg-sky-500/25'
                                  : 'bg-amber-500/15 border-amber-500/40 text-amber-400 hover:bg-amber-500/25')
                            : isDark ? 'border-slate-800 text-slate-500 hover:text-white hover:bg-slate-800' : 'border-slate-200 text-slate-400 hover:text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {cust.is_inactive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    {/* Tags: Categoria, Status de Pipeline e Status de Inativação */}
                    <div className="flex items-center gap-1.5 flex-wrap mb-3.5">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                        isDark ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}>
                        {cust.category || 'Mecânica Geral'}
                      </span>

                      {!cust.is_inactive ? (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          (cust.pipeline_stage === 'cliente_ativo' || cust.pipeline_stage === 'ganho')
                            ? isDark ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : cust.pipeline_stage === 'negociacao'
                              ? isDark ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' : 'bg-amber-50 border-amber-200 text-amber-700'
                              : isDark ? 'bg-slate-800/60 border-slate-700 text-slate-400' : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}>
                          {cust.pipeline_stage === 'cliente_ativo' ? 'Cliente Ativo' : cust.pipeline_stage === 'ganho' ? 'Parceria Fechada' : cust.pipeline_stage === 'negociacao' ? 'Em Negociação' : 'Lead'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInactivityModalCustomer(cust);
                          }}
                          className={`text-[10px] font-black px-2 py-0.5 rounded-md border flex items-center gap-1 transition cursor-pointer ${
                            cust.inactivity_reason === 'bloqueado'
                              ? 'bg-rose-500/15 border-rose-500/40 text-rose-400 hover:bg-rose-500/25'
                              : cust.inactivity_reason === 'distribuidor'
                                ? 'bg-sky-500/15 border-sky-500/40 text-sky-400 hover:bg-sky-500/25'
                                : cust.inactivity_reason === 'fechou_oficina'
                                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-400 hover:bg-amber-500/25'
                                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                          }`}
                          title="Clique para gerenciar o status de inativação"
                        >
                          {cust.inactivity_reason === 'bloqueado' && <ShieldAlert className="w-3 h-3 shrink-0" />}
                          {cust.inactivity_reason === 'distribuidor' && <Handshake className="w-3 h-3 shrink-0" />}
                          {cust.inactivity_reason === 'fechou_oficina' && <Store className="w-3 h-3 shrink-0" />}
                          <span>
                            {cust.inactivity_reason === 'bloqueado' ? 'Inativo • Bloqueado' :
                             cust.inactivity_reason === 'distribuidor' ? 'Inativo • Distribuidor' :
                             cust.inactivity_reason === 'fechou_oficina' ? 'Inativo • Fechou' : 'Inativo'}
                          </span>
                          {cust.inactivity_reason === 'distribuidor' && cust.allow_marketing_campaigns && (
                            <span className="text-[9px] px-1 py-0.2 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                              Rifas OK
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Informações de Contato e Documento */}
                    <div className="space-y-1.5 text-xs text-slate-400 pt-1 border-t border-slate-800/40">
                      {/* Telefone & WhatsApp */}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex items-center gap-1.5 font-semibold truncate text-slate-300">
                          <Phone className="w-3 h-3 text-slate-500 shrink-0" />
                          <span className="truncate">{cust.phone || 'Sem telefone'}</span>
                        </span>
                        {cleanDigits && (
                          <a
                            href={`https://wa.me/55${cleanDigits}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="px-2 py-0.5 rounded-md bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-white font-bold text-[10px] flex items-center gap-1 transition"
                            title="Conversar no WhatsApp"
                          >
                            <MessageCircle className="w-2.5 h-2.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </div>

                      {/* Telefone 2 / Recado */}
                      {cust.phone2 && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="flex items-center gap-1.5 font-semibold truncate text-slate-400">
                            <Phone className="w-3 h-3 text-slate-500 shrink-0" />
                            <span className="truncate">{cust.phone2} <span className="text-[9px] text-amber-500/80 font-normal">(Tel 2)</span></span>
                          </span>
                          {cust.phone2.replace(/\D/g, '') && (
                            <a
                              href={`https://wa.me/55${cust.phone2.replace(/\D/g, '')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="px-2 py-0.5 rounded-md bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-white font-bold text-[10px] flex items-center gap-1 transition"
                              title="Conversar no WhatsApp (Tel 2)"
                            >
                              <MessageCircle className="w-2.5 h-2.5" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                        </div>
                      )}

                      {/* Email */}
                      {cust.email && (
                        <div className="flex items-center gap-1.5 text-[11px] truncate text-slate-400">
                          <Mail className="w-3 h-3 text-slate-500 shrink-0" />
                          <span className="truncate">{cust.email}</span>
                        </div>
                      )}

                      {/* CNPJ / CPF */}
                      {doc && (
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                          <ShieldCheck className="w-3 h-3 text-slate-500 shrink-0" />
                          <span>{isCnpj ? `CNPJ: ${doc}` : `CPF: ${doc}`}</span>
                        </div>
                      )}

                      {/* Localidade (Mapa exibido estritamente se houver endereço cadastrado) */}
                      <div className="flex items-center justify-between gap-2 text-[11px] pt-0.5">
                        <span className="flex items-center gap-1 text-slate-400 truncate">
                          <MapPin className="w-3 h-3 text-slate-500 shrink-0" />
                          <span className="truncate">{cust.address?.trim() || `${cust.city || 'Brasília'} • ${cust.state || 'DF'}`}</span>
                        </span>
                        {cust.address && cust.address.trim() && (
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${cust.address.trim()}, ${cust.city || 'DF'}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="px-1.5 py-0.5 rounded-md bg-blue-500/10 hover:bg-blue-500 text-blue-400 hover:text-white text-[10px] font-bold flex items-center gap-1 transition shrink-0"
                            title="Abrir endereço no Google Maps"
                          >
                            <span>Mapa</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Equipamentos */}
                    {equipments.length > 0 && (
                      <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                        <Wrench className="w-3 h-3 text-amber-500 shrink-0" />
                        {equipments.slice(0, 3).map((eq, idx) => {
                          const eqLabel = typeof eq === 'string'
                            ? eq
                            : (eq.model ? `${eq.type} (${eq.model})` : eq.type);
                          return (
                            <span 
                              key={idx} 
                              className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20 truncate max-w-[150px]"
                              title={eqLabel}
                            >
                              {eqLabel}
                            </span>
                          );
                        })}
                        {equipments.length > 3 && (
                          <span className="text-[10px] text-slate-500 font-bold">+{equipments.length - 3}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Rodapé do Card com Ação de Abrir Ficha */}
                  <div className="mt-4 pt-3 border-t border-slate-800/40 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-medium truncate max-w-[150px]">
                      {cust.category || 'Oficina'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenDetails(cust);
                      }}
                      className="text-xs font-bold text-amber-500 hover:text-amber-400 flex items-center gap-1 transition cursor-pointer"
                    >
                      <span>Abrir Ficha</span>
                      <span>&rarr;</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ======================================================== */
          /* MODO TABELA / LISTA                                      */
          /* ======================================================== */
          <div className={`overflow-x-auto border rounded-2xl shadow-xs ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}>
            <table className="w-full text-left border-collapse text-xs">
              <thead className={`border-b text-[11px] uppercase tracking-wider font-extrabold ${
                isDark ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}>
                <tr>
                  <th className="p-3.5 relative" data-col-menu>
                    <button
                      type="button"
                      onClick={() => setOpenColMenu(openColMenu === 'name' ? null : 'name')}
                      className="flex items-center gap-1 uppercase hover:text-amber-400 cursor-pointer"
                    >
                      <span>Cliente &amp; Fantasia</span>
                      <span className="text-[10px] opacity-70">{sortBy === 'name_desc' ? '↓' : '↑'}</span>
                    </button>
                    {openColMenu === 'name' && (
                      <div className={`absolute left-2 top-full mt-1 z-30 w-44 p-1.5 rounded-xl border shadow-xl normal-case font-semibold ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                        <button type="button" onClick={() => { setSortBy('name_asc'); setOpenColMenu(null); }} className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-amber-500/15 cursor-pointer">Ordenar A → Z</button>
                        <button type="button" onClick={() => { setSortBy('name_desc'); setOpenColMenu(null); }} className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-amber-500/15 cursor-pointer">Ordenar Z → A</button>
                        <button type="button" onClick={() => { setSortBy('recent'); setOpenColMenu(null); }} className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-amber-500/15 cursor-pointer">Mais recentes</button>
                      </div>
                    )}
                  </th>
                  <th className="p-3.5 relative" data-col-menu>
                    <button
                      type="button"
                      onClick={() => setOpenColMenu(openColMenu === 'abc' ? null : 'abc')}
                      className={`flex items-center gap-1 uppercase hover:text-amber-400 cursor-pointer ${(abcFilter !== 'all' || priorityFilter !== 'all') ? 'text-amber-400' : ''}`}
                    >
                      <span>Curva / RFV</span>
                      <span className="text-[10px]">▾</span>
                    </button>
                    {openColMenu === 'abc' && (
                      <div className={`absolute left-2 top-full mt-1 z-30 w-48 p-2 rounded-xl border shadow-xl normal-case font-semibold space-y-1.5 ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                        <p className="text-[10px] uppercase text-slate-400 px-1">Curva ABC</p>
                        <div className="flex gap-1">
                          {['all', 'A', 'B', 'C'].map((c) => {
                            const cnt = c === 'all' ? filteredCustomers.length : filteredCustomers.filter((x) => x.abc_class === c).length;
                            return (
                              <button key={c} type="button" onClick={() => { setAbcFilter(c); setCurrentPage(1); setOpenColMenu(null); }} className={`flex-1 py-1 rounded text-[11px] font-bold cursor-pointer tabular-nums ${abcFilter === c ? 'bg-amber-500 text-slate-950' : 'bg-slate-800/60 hover:bg-slate-700'}`}>
                                {c === 'all' ? `Todas (${cnt})` : `${c} (${cnt})`}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[10px] uppercase text-slate-400 px-1 pt-1">Prioridade</p>
                        <div className="flex gap-1">
                          {['all', 'P0', 'P1', 'P2'].map((p) => {
                            const cnt = p === 'all' ? filteredCustomers.length : filteredCustomers.filter((x) => x.priority_band === p).length;
                            return (
                              <button key={p} type="button" onClick={() => { setPriorityFilter(p); setCurrentPage(1); setOpenColMenu(null); }} className={`flex-1 py-1 rounded text-[11px] font-bold cursor-pointer tabular-nums ${priorityFilter === p ? 'bg-amber-500 text-slate-950' : 'bg-slate-800/60 hover:bg-slate-700'}`}>
                                {p === 'all' ? `Todas` : `${p} (${cnt})`}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </th>
                  <th className="p-3.5 relative" data-col-menu>
                    <button
                      type="button"
                      onClick={() => setOpenColMenu(openColMenu === 'origin' ? null : 'origin')}
                      className={`flex items-center gap-1 uppercase hover:text-amber-400 cursor-pointer ${acquisitionOriginFilter !== 'all' ? 'text-amber-400' : ''}`}
                    >
                      <span>Origem</span>
                      <span className="text-[10px]">▾</span>
                    </button>
                    {openColMenu === 'origin' && (
                      <div className={`absolute left-2 top-full mt-1 z-30 w-48 p-1.5 rounded-xl border shadow-xl normal-case font-semibold ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                        {[
                          ['all', 'Todas origens'],
                          ['em_analise', 'Em análise'],
                          ['google_ads', 'Google Ads'],
                          ['site_organico', 'Site / Google Orgânico'],
                          ['meta_ads', 'Meta Ads'],
                          ['instagram_organico', 'Instagram Orgânico'], ['whatsapp_status', 'Status do WhatsApp'],
                          ['indicacao', 'Indicação'],
                          ['equipe_externa', 'Equipe Externa'],
                        ].map(([k, lbl]) => {
                          const cnt = k === 'all'
                            ? filteredCustomers.length
                            : filteredCustomers.filter((x) => (x.acquisition_origin || 'em_analise') === k).length;
                          return (
                            <button key={k} type="button" onClick={() => { setAcquisitionOriginFilter(k); setCurrentPage(1); setOpenColMenu(null); }} className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${acquisitionOriginFilter === k ? 'bg-amber-500/20 text-amber-400 font-bold' : 'hover:bg-slate-800/60'}`}>
                              <span>{lbl}</span>
                              <span className="text-[10px] opacity-70 tabular-nums">{cnt}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </th>
                  <th className="p-3.5">Contato</th>
                  <th className="p-3.5 relative" data-col-menu>
                    <button
                      type="button"
                      onClick={() => setOpenColMenu(openColMenu === 'city' ? null : 'city')}
                      className={`flex items-center gap-1 uppercase hover:text-amber-400 cursor-pointer ${cityFilter !== 'all' ? 'text-amber-400' : ''}`}
                    >
                      <span>Localidade</span>
                      <span className="text-[10px]">▾</span>
                    </button>
                    {openColMenu === 'city' && (() => {
                      const cityCounts = {};
                      customers.forEach((x) => {
                        const label = `${x.city || 'Brasília'} • ${x.state || 'DF'}`;
                        cityCounts[label] = (cityCounts[label] || 0) + 1;
                      });
                      const sortedCities = Object.entries(cityCounts).sort((a, b) => b[1] - a[1]);
                      return (
                        <div className={`absolute left-2 top-full mt-1 z-30 w-52 max-h-64 overflow-y-auto p-1.5 rounded-xl border shadow-xl normal-case font-semibold ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                          <button type="button" onClick={() => { setCityFilter('all'); setOpenColMenu(null); }} className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${cityFilter === 'all' ? 'bg-amber-500/20 text-amber-400 font-bold' : 'hover:bg-slate-800/60'}`}>
                            <span>Todas localidades</span>
                            <span className="text-[10px] opacity-70 tabular-nums">{customers.length}</span>
                          </button>
                          {sortedCities.map(([lbl, cnt]) => (
                            <button key={lbl} type="button" onClick={() => { setCityFilter(lbl); setOpenColMenu(null); }} className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${cityFilter === lbl ? 'bg-amber-500/20 text-amber-400 font-bold' : 'hover:bg-slate-800/60'}`}>
                              <span className="truncate">{lbl}</span>
                              <span className="text-[10px] opacity-70 tabular-nums">{cnt}</span>
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </th>
                  <th className="p-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => setSortBy(sortBy === 'rfv_v_desc' ? 'name_asc' : 'rfv_v_desc')}
                      className={`inline-flex items-center gap-1 uppercase hover:text-amber-400 cursor-pointer ${sortBy === 'rfv_v_desc' ? 'text-amber-400' : ''}`}
                      title="Ordenar por maior valor gasto"
                    >
                      <span>Total (R$)</span>
                      <span className="text-[10px]">⇅</span>
                    </button>
                  </th>
                  <th className="p-3.5 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-xs text-slate-400">
                      Nenhum cliente encontrado para os filtros ativos. Ajuste os filtros acima ou nos títulos das colunas.
                    </td>
                  </tr>
                ) : filteredCustomers
                  .filter((cust) => cityFilter === 'all' || `${cust.city || 'Brasília'} • ${cust.state || 'DF'}` === cityFilter)
                  .map((cust) => {
                  const cleanPhone = (cust.phone || '').replace(/\D/g, '');
                  const originKey = cust.acquisition_origin || 'em_analise';
                  const originBadge = ORIGIN_BADGE_MAP[originKey] || ORIGIN_BADGE_MAP.em_analise;
                  return (
                    <tr 
                      key={cust.id}
                      onClick={() => setSlideOverCustomer(cust)}
                      className={`transition cursor-pointer ${
                        isDark ? 'hover:bg-slate-800/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="p-3.5">
                        <div className="font-black text-xs text-white">{cust.name}</div>
                        <div className="text-[11px] text-amber-500 font-semibold">{cust.fantasy_name || '—'}</div>
                        {Array.isArray(cust.equipments) && cust.equipments.length > 0 && (
                          <div className="flex items-center gap-1 mt-1 flex-wrap">
                            <Wrench className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                            {cust.equipments.slice(0, 2).map((eq, idx) => {
                              const eqLabel = typeof eq === 'string' ? eq : (eq.model ? `${eq.type} (${eq.model})` : eq.type);
                              return (
                                <span key={idx} className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 truncate max-w-[130px]" title={eqLabel}>
                                  {eqLabel}
                                </span>
                              );
                            })}
                            {cust.equipments.length > 2 && (
                              <span className="text-[9px] text-slate-500 font-bold">+{cust.equipments.length - 2}</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-1 flex-wrap">
                          {cust.abc_class ? (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                              cust.abc_class === 'A' ? 'bg-amber-500/20 text-amber-400'
                                : cust.abc_class === 'B' ? 'bg-sky-500/15 text-sky-400'
                                : 'bg-slate-500/20 text-slate-400'
                            }`}>
                              {cust.abc_class}
                            </span>
                          ) : <span className="text-slate-500">—</span>}
                          {cust.rfv_code && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-400 tabular-nums">
                              {cust.rfv_code}
                            </span>
                          )}
                          {cust.priority_band && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                              cust.priority_band === 'P0' ? 'bg-rose-500/20 text-rose-400'
                                : cust.priority_band === 'P1' ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-400'
                            }`}>
                              {cust.priority_band}
                            </span>
                          )}
                        </div>
                        {cust.rfv_r_days != null && (
                          <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">{cust.rfv_r_days}d sem compra</div>
                        )}
                      </td>
                      <td className="p-3.5">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${originBadge.cls}`}>
                          {originBadge.label}
                        </span>
                      </td>
                      <td className="p-3.5 text-[11px]">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 font-bold">
                            <span>{cust.phone || '—'}</span>
                            {cleanPhone && (
                              <a 
                                href={`https://wa.me/55${cleanPhone}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-emerald-400"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                          {cust.phone2 && (
                            <div className="flex items-center gap-1.5 text-slate-400 text-[10px]">
                              <span>{cust.phone2}</span>
                              {cust.phone2.replace(/\D/g, '') && (
                                <a 
                                  href={`https://wa.me/55${cust.phone2.replace(/\D/g, '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-emerald-400/80 hover:text-emerald-300"
                                  title="WhatsApp (Tel 2)"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="text-slate-400 truncate max-w-[160px]">{cust.email || '—'}</div>
                      </td>
                      <td className="p-3.5 text-[11px] text-slate-400">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate max-w-[160px]">{`${cust.city || 'Brasília'} • ${cust.state || 'DF'}`}</span>
                        </div>
                      </td>
                      <td className="p-3.5 text-right font-black tabular-nums text-emerald-400">
                        {Number(cust.rfv_v_total || 0) > 0
                          ? Number(cust.rfv_v_total).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                          : '—'}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInactivityModalCustomer(cust);
                            }}
                            title={cust.is_inactive ? "Gerenciar status de inativação" : "Marcar cliente como inativo"}
                            className={`p-1.5 rounded-lg border text-xs transition cursor-pointer ${
                              cust.is_inactive 
                                ? (cust.inactivity_reason === 'bloqueado' ? 'bg-rose-500/15 border-rose-500/40 text-rose-400' : 'bg-sky-500/15 border-sky-500/40 text-sky-400')
                                : isDark ? 'border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800' : 'border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            {cust.is_inactive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                          </button>
                          <span className="text-amber-500 font-bold hover:underline">
                            Abrir Ficha &rarr;
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* BARRA FIXA DE PAGINAÇÃO NO BANCO DE DADOS (POSTGRESQL LIMIT/OFFSET) */}
      {totalCustomers > 0 && (
        <div className={`px-4 sm:px-6 py-2.5 border-t flex flex-wrap items-center justify-between gap-3 shrink-0 ${
          isDark ? 'bg-slate-900/95 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}>
          {/* Informações de Exibição */}
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>
              Exibindo <strong className={isDark ? 'text-white' : 'text-slate-900'}>
                {Math.min((currentPage - 1) * pageSize + 1, totalCustomers)}–{Math.min(currentPage * pageSize, totalCustomers)}
              </strong> de <strong className={isDark ? 'text-white' : 'text-slate-900'}>{totalCustomers}</strong> clientes
            </span>
            {(search || selectedCategory !== 'all' || selectedStage !== 'all') && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 font-semibold border border-amber-500/20">
                filtrados
              </span>
            )}
          </div>

          {/* Controles de Navegação e Tamanho de Página */}
          <div className="flex items-center gap-3">
            {/* Seletor de Itens por Página */}
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <span className="hidden sm:inline">Por página:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className={`px-2 py-1 rounded-lg text-xs font-bold border transition outline-none cursor-pointer ${
                  isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <option value={24}>24</option>
                <option value={48}>48</option>
                <option value={96}>96</option>
                <option value={200}>200</option>
              </select>
            </div>

            {/* Botões de Página Anterior / Próxima */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1 || loading}
                title="Página Anterior"
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center gap-1 transition cursor-pointer ${
                  currentPage <= 1 || loading
                    ? 'opacity-40 cursor-not-allowed border-transparent text-slate-500'
                    : isDark
                      ? 'border-slate-800 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Anterior</span>
              </button>

              <span className="px-2 py-1 text-xs font-extrabold text-amber-500">
                {currentPage} / {totalPages}
              </span>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages || loading}
                title="Próxima Página"
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center gap-1 transition cursor-pointer ${
                  currentPage >= totalPages || loading
                    ? 'opacity-40 cursor-not-allowed border-transparent text-slate-500'
                    : isDark
                      ? 'border-slate-800 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <span className="hidden sm:inline">Próxima</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CADASTRO RÁPIDO DE CLIENTE */}
      <CustomerMergeModal
        isOpen={showMergeModal}
        onClose={() => setShowMergeModal(false)}
        onMerged={() => loadCustomers()}
      />

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs select-none">
          <div className={`w-full max-w-md rounded-2xl border shadow-2xl p-6 ${
            isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <h3 className="font-black text-base">Cadastrar Novo Cliente</h3>
              <button 
                type="button" 
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomer} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-400 block mb-1">Nome do Cliente / Responsável *</label>
                <input
                  type="text"
                  required
                  value={newCustomerData.name}
                  onChange={(e) => setNewCustomerData({ ...newCustomerData, name: e.target.value })}
                  placeholder="Ex: Carlos Eduardo"
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                    isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-400 block mb-1">Nome Fantasia da Oficina</label>
                <input
                  type="text"
                  value={newCustomerData.fantasy_name}
                  onChange={(e) => setNewCustomerData({ ...newCustomerData, fantasy_name: e.target.value })}
                  placeholder="Ex: Auto Mecânica Polara"
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                    isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">CPF</label>
                  <input
                    type="text"
                    value={newCustomerData.cpf}
                    onChange={(e) => setNewCustomerData({ ...newCustomerData, cpf: e.target.value })}
                    placeholder="000.000.000-00"
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">CNPJ</label>
                  <input
                    type="text"
                    value={newCustomerData.cnpj}
                    onChange={(e) => setNewCustomerData({ ...newCustomerData, cnpj: e.target.value })}
                    placeholder="00.000.000/0001-00"
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">Telefone Principal (WhatsApp)</label>
                  <input
                    type="text"
                    value={newCustomerData.phone}
                    onChange={(e) => setNewCustomerData({ ...newCustomerData, phone: e.target.value })}
                    placeholder="(61) 90000-0000"
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">Telefone 2 / Recado</label>
                  <input
                    type="text"
                    value={newCustomerData.phone2}
                    onChange={(e) => setNewCustomerData({ ...newCustomerData, phone2: e.target.value })}
                    placeholder="(61) 98888-8888"
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">Tipo de Oficina</label>
                  <select
                    value={newCustomerData.category}
                    onChange={(e) => setNewCustomerData({ ...newCustomerData, category: e.target.value })}
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  >
                    {CATEGORIES.filter(c => c !== 'all').map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">Email</label>
                  <input
                    type="email"
                    value={newCustomerData.email}
                    onChange={(e) => setNewCustomerData({ ...newCustomerData, email: e.target.value })}
                    placeholder="contato@oficina.com.br"
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{creating ? 'Salvando...' : 'Cadastrar no Banco'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE GESTÃO DE INATIVAÇÃO DE CLIENTE */}
      <CustomerInactivityModal
        customer={inactivityModalCustomer}
        isOpen={Boolean(inactivityModalCustomer)}
        onClose={() => setInactivityModalCustomer(null)}
        onSuccess={(updated) => {
          setCustomers(prev => prev.map(c => c.id === updated.id ? { ...c, ...updated } : c));
          if (activeCustomer && activeCustomer.id === updated.id) {
            setActiveCustomer(prev => ({ ...prev, ...updated }));
          }
        }}
      />
      {/* Gaveta Lateral (Slide-over) do Cliente */}
      <CustomerSlideOver
        customer={slideOverCustomer}
        onClose={() => setSlideOverCustomer(null)}
        onOpenFullProfile={(c) => {
          setSlideOverCustomer(null);
          handleOpenDetails(c);
        }}
        onCustomerUpdated={(updated) => {
          setCustomers((prev) => prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
          setSlideOverCustomer((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
        }}
      />
    </div>
  );
}
