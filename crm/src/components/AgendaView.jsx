import React, { useState, useEffect } from 'react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { crmApiFetch } from '../utils/api';
import { autoSyncEventToGoogle, autoRemoveEventFromGoogle, fetchGoogleStatus } from '../utils/googleCalendarSync';
import CustomerProfilePage from './CustomerProfilePage';
import { 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight, 
  Clock, 
  Plus, 
  Search, 
  MapPin, 
  Check, 
  RefreshCw, 
  ExternalLink, 
  X,
  User,
  Building2,
  Filter,
  CheckCircle2,
  Edit2,
  Trash2,
  Download,
  Sparkles,
  Share2,
  Key,
  Loader2,
  Wrench
} from 'lucide-react';
import { screenAccess } from '../utils/screenAccess';

function buildGoogleCalendarUrl(apt) {
  if (!apt) return 'https://calendar.google.com';
  const title = encodeURIComponent(apt.title || 'Visita Comercial Athena');
  const details = encodeURIComponent(apt.description || 'Visita comercial agendada via Athena CRM');
  const location = encodeURIComponent(apt.location || 'Brasília - DF');

  let startIso = '';
  let endIso = '';

  try {
    const sDate = new Date(apt.start_time);
    const eDate = apt.end_time ? new Date(apt.end_time) : new Date(sDate.getTime() + 60 * 60 * 1000);
    startIso = sDate.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    endIso = eDate.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  } catch (_) {
    const today = ymdLocal(new Date()).replace(/-/g, '');
    startIso = `${today}T130000Z`;
    endIso = `${today}T140000Z`;
  }

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${startIso}/${endIso}&details=${details}&location=${location}`;
}

function downloadIcsCalendar(appointments) {
  if (!appointments || appointments.length === 0) return;
  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Athena Solucoes Automotivas//CRM Agenda//PT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];

  appointments.forEach(apt => {
    try {
      const sDate = new Date(apt.start_time);
      const eDate = apt.end_time ? new Date(apt.end_time) : new Date(sDate.getTime() + 60 * 60 * 1000);
      const dtStart = sDate.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
      const dtEnd = eDate.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

      icsLines.push('BEGIN:VEVENT');
      icsLines.push(`UID:${apt.id || Date.now()}@athenaconsultoria.com.br`);
      icsLines.push(`SUMMARY:${(apt.title || 'Compromisso Athena').replace(/,/g, '\\,')}`);
      icsLines.push(`DESCRIPTION:${(apt.description || '').replace(/\n/g, '\\n').replace(/,/g, '\\,')}`);
      if (apt.location) {
        icsLines.push(`LOCATION:${apt.location.replace(/,/g, '\\,')}`);
      }
      icsLines.push(`DTSTART:${dtStart}`);
      icsLines.push(`DTEND:${dtEnd}`);
      icsLines.push('STATUS:CONFIRMED');
      icsLines.push('BEGIN:VALARM');
      icsLines.push('ACTION:DISPLAY');
      icsLines.push('DESCRIPTION:Lembrete de Visita Comercial Athena');
      icsLines.push('TRIGGER:-PT1H');
      icsLines.push('END:VALARM');
      icsLines.push('END:VEVENT');
    } catch (_) {}
  });

  icsLines.push('END:VCALENDAR');
  const blob = new Blob([icsLines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `athena-agenda-${ymdLocal(new Date())}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getBirthdaysForDate(date, members) {
  if (!date || !members || members.length === 0) return [];
  const targetMonth = date.getMonth() + 1;
  const targetDay = date.getDate();

  return members.filter(m => {
    const bStr = m.birthDate || m.birth_date;
    if (!bStr) return false;
    if (bStr.includes('-')) {
      const parts = bStr.split('-');
      if (parts.length >= 3) {
        return parseInt(parts[1], 10) === targetMonth && parseInt(parts[2], 10) === targetDay;
      }
    } else if (bStr.includes('/')) {
      const parts = bStr.split('/');
      if (parts.length >= 2) {
        return parseInt(parts[1], 10) === targetMonth && parseInt(parts[0], 10) === targetDay;
      }
    }
    return false;
  });
}

// Data local AAAA-MM-DD (toISOString usa UTC: depois das 21h em Brasília caía no dia seguinte)
const ymdLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function AgendaView({ onNavigate, crmPermissions = {} }) {
  const { isDark } = useTheme();
  const { user, hasPermission } = useAuth();
  // Ver a Agenda e agendar visitas são permissões separadas (Equipe → padrão do cargo / exceção)
  const canSchedule = screenAccess(user, crmPermissions).scheduleVisits;
  const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
  const checkPerm = (key) => (typeof hasPermission === 'function' ? hasPermission(key) : (isAdmin || Boolean(user?.permissions?.[key]) || key === 'agenda'));
  const canUseAgendaSync = checkPerm('agenda');
  const canAccessAssinaturas = checkPerm('assinaturas');
  // No celular a semana inteira (7 colunas) fica ilegível: abre no dia
  const [viewMode, setViewMode] = useState(() => (typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches ? 'diario' : 'semanal')); // 'mensal' | 'semanal' | 'diario'
  const [currentDate, setCurrentDate] = useState(new Date());
  const [appointments, setAppointments] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [loading, setLoading] = useState(true);

  // Visualização e Acesso Direto à Ficha do Cliente
  const [activeCustomerProfile, setActiveCustomerProfile] = useState(null);
  const [loadingCustomerDossier, setLoadingCustomerDossier] = useState(false);
  const [dossierError, setDossierError] = useState('');

  // Auto-carregamento de cliente se especificado na URL (?clienteId=xxx)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlCustId = params.get('clienteId') || params.get('customerId') || params.get('id');
      if (urlCustId && window.location.pathname.startsWith('/agenda')) {
        crmApiFetch(`/crm/customers/${urlCustId}?_t=${Date.now()}`)
          .then(res => res.ok ? res.json() : null)
          .then(json => {
            if (json?.data) {
              setActiveCustomerProfile(json.data);
            }
          })
          .catch(() => {});
      }
    } catch (_) {}
  }, []);

  // Abre a Ficha do Cliente a partir de um Agendamento da Agenda
  const handleOpenCustomerDossier = async (apt) => {
    if (!apt) return;
    setLoadingCustomerDossier(true);
    setDossierError('');

    try {
      let targetCustomerId = apt.customer_id;
      let clientName = '';

      if (apt.customer_name) {
        clientName = apt.customer_name;
      } else if (apt.customer_fantasy) {
        clientName = apt.customer_fantasy;
      } else if (apt.title && apt.title.includes(':')) {
        clientName = apt.title.split(':').slice(1).join(':').trim();
      } else {
        clientName = (apt.title || '').trim();
      }

      // 1. Se tem customer_id direto e válido (não é lead_ ou radar_)
      if (targetCustomerId && !String(targetCustomerId).startsWith('lead_') && !String(targetCustomerId).startsWith('radar_')) {
        const res = await crmApiFetch(`/crm/customers/${targetCustomerId}?_t=${Date.now()}`);
        if (res.ok) {
          const json = await res.json();
          if (json?.data) {
            setActiveCustomerProfile(json.data);
            try {
              const url = new URL(window.location.href);
              url.searchParams.set('clienteId', json.data.id);
              window.history.pushState({}, '', url.pathname + (url.search ? url.search : ''));
            } catch (_) {}
            setLoadingCustomerDossier(false);
            return;
          }
        }
      }

      // 2. Se for lead_id ou workshop_id, busca o lead correspondente para obter o customer_id
      const possibleLeadId = apt.lead_id || (targetCustomerId && String(targetCustomerId).startsWith('lead_') ? targetCustomerId : null);
      if (possibleLeadId) {
        try {
          const leadRes = await crmApiFetch(`/crm/leads?_t=${Date.now()}`);
          if (leadRes.ok) {
            const leadJson = await leadRes.json();
            const list = Array.isArray(leadJson?.data) ? leadJson.data : [];
            const foundLead = list.find(l => l.id === possibleLeadId);
            if (foundLead) {
              if (foundLead.customer_id) {
                const cRes = await crmApiFetch(`/crm/customers/${foundLead.customer_id}?_t=${Date.now()}`);
                if (cRes.ok) {
                  const cJson = await cRes.json();
                  if (cJson?.data) {
                    setActiveCustomerProfile(cJson.data);
                    try {
                      const url = new URL(window.location.href);
                      url.searchParams.set('clienteId', cJson.data.id);
                      window.history.pushState({}, '', url.pathname + (url.search ? url.search : ''));
                    } catch (_) {}
                    setLoadingCustomerDossier(false);
                    return;
                  }
                }
              }
              if (!clientName) clientName = foundLead.name || foundLead.company || '';
            }
          }
        } catch (_) {}
      }

      // 3. Busca por nome / razão / fantasia na base de clientes
      if (clientName) {
        const cleanName = clientName.replace(/[^\w\s\d]/gi, ' ').trim();
        const searchRes = await crmApiFetch(`/crm/customers?search=${encodeURIComponent(cleanName)}&limit=10&_t=${Date.now()}`);
        if (searchRes.ok) {
          const searchJson = await searchRes.json();
          const list = searchJson?.data?.customers || (Array.isArray(searchJson?.data) ? searchJson.data : []);
          if (list.length > 0) {
            const match = list.find(c => 
              (c.name && c.name.toLowerCase().includes(clientName.toLowerCase())) ||
              (c.fantasy_name && c.fantasy_name.toLowerCase().includes(clientName.toLowerCase()))
            ) || list[0];

            const fullRes = await crmApiFetch(`/crm/customers/${match.id}?_t=${Date.now()}`);
            if (fullRes.ok) {
              const fullJson = await fullRes.json();
              if (fullJson?.data) {
                setActiveCustomerProfile(fullJson.data);
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.set('clienteId', fullJson.data.id);
                  window.history.pushState({}, '', url.pathname + (url.search ? url.search : ''));
                } catch (_) {}
                setLoadingCustomerDossier(false);
                return;
              }
            }
            setActiveCustomerProfile(match);
            try {
              const url = new URL(window.location.href);
              url.searchParams.set('clienteId', match.id);
              window.history.pushState({}, '', url.pathname + (url.search ? url.search : ''));
            } catch (_) {}
            setLoadingCustomerDossier(false);
            return;
          }
        }
      }

      // 4. Fallback: cria perfil inicial para o cliente do agendamento com os dados conhecidos
      const fallbackCustomer = {
        id: `cust_temp_${Date.now()}`,
        name: clientName || 'Oficina / Cliente Agendado',
        fantasy_name: clientName || 'Centro Automotivo DF',
        address: apt.location || '',
        category: 'Mecânica Geral',
        pipeline_stage: 'lead',
        notes: `Cliente agendado para visita comercial: ${apt.title || ''}\nLocal: ${apt.location || ''}\nData: ${apt.start_time || ''}`,
        equipments: []
      };
      setActiveCustomerProfile(fallbackCustomer);
    } catch (err) {
      console.error('Falha ao abrir ficha do cliente:', err);
    } finally {
      setLoadingCustomerDossier(false);
    }
  };

  // Agenda Google pessoal: conexão e sincronização feitas pelo servidor (renova o acesso sozinho)
  const [syncingGoogle, setSyncingGoogle] = useState(false);
  const [googleSyncSuccess, setGoogleSyncSuccess] = useState(false);
  const [googleStatus, setGoogleStatus] = useState({ configured: false, connected: false, scope: 'mine' });
  const [googleNotice, setGoogleNotice] = useState('');
  const googleAccessToken = Boolean(googleStatus.connected);
  const googleAccount = googleStatus.google_email || '';
  const googleSyncScope = googleStatus.scope || 'mine';

  const refreshGoogleStatus = () => fetchGoogleStatus().then(setGoogleStatus).catch(() => {});

  useEffect(() => {
    refreshGoogleStatus();
    // Volta do login do Google (?google=conectado|erro|cancelado)
    const params = new URLSearchParams(window.location.search);
    const result = params.get('google');
    if (result) {
      if (result === 'conectado') {
        setGoogleNotice('Agenda Google conectada. As visitas passam a ir para o Google automaticamente.');
        setGoogleSyncSuccess(true);
        setTimeout(() => setGoogleSyncSuccess(false), 4000);
      } else if (result === 'erro') {
        setGoogleNotice(`Não foi possível conectar o Google: ${params.get('motivo') || 'tente de novo'}`);
      }
      params.delete('google');
      params.delete('motivo');
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
    }
    // limpa o token antigo do navegador (modelo anterior, expirava em 1 hora)
    localStorage.removeItem('athena_google_token');
  }, []);

  const handleConnectGoogleOAuth = async () => {
    try {
      const res = await crmApiFetch('/crm/google/auth-url');
      const json = await res.json().catch(() => ({}));
      if (json?.authUrl) window.location.href = json.authUrl;
      else setGoogleNotice(json?.error || 'Não foi possível iniciar a conexão com o Google.');
    } catch (_) {
      setGoogleNotice('Não foi possível iniciar a conexão com o Google.');
    }
  };

  const handleDisconnectGoogle = async () => {
    await crmApiFetch('/crm/google', { method: 'DELETE' }).catch(() => {});
    refreshGoogleStatus();
  };

  const handleGoogleScope = async (next) => {
    setGoogleStatus((g) => ({ ...g, scope: next }));
    await crmApiFetch('/crm/google/settings', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope: next }),
    }).catch(() => {});
    refreshGoogleStatus();
  };

  // Modal Detalhes / Edição / Exclusão de Agendamento
  const [selectedAppointment, setSelectedAppointment] = useState(null);
  const [isEditingAppointment, setIsEditingAppointment] = useState(false);
  const [editForm, setEditForm] = useState({
    title: '',
    type: 'visita',
    date: '',
    start_time: '10:00',
    end_time: '11:00',
    location: '',
    description: ''
  });

  // Modal Novo Agendamento
  const [showEventModal, setShowEventModal] = useState(false);
  const [newEvent, setNewEvent] = useState({
    title: '',
    customer_id: '',
    description: '',
    date: ymdLocal(new Date()),
    start_time: '10:00',
    end_time: '11:00',
    type: 'visita',
    location: ''
  });

  // Linha vermelha do horário atual (Google Calendar live indicator)
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Carregar Agendamentos com Fallback Resiliente para LocalStorage
  const loadAppointments = async () => {
    setLoading(true);
    let localApts = [];
    try {
      const stored = localStorage.getItem('athena_crm_appointments');
      if (stored) localApts = JSON.parse(stored);
    } catch (_) {}

    try {
      const res = await crmApiFetch('/crm/appointments');
      if (res.ok) {
        const data = await res.json();
        const serverApts = Array.isArray(data.data) ? data.data : [];
        // Servidor é a fonte da verdade. Do cache local só ficam os eventos recém-criados que ainda
        // não chegaram ao servidor (≤ 10 min); antes, eventos apagados em outro lugar nunca saíam da tela.
        const map = new Map();
        const recent = Date.now() - 10 * 60 * 1000;
        localApts.forEach(a => {
          const created = Date.parse(a.created_at || '') || 0;
          if (a?.id && created >= recent) map.set(a.id, a);
        });
        serverApts.forEach(a => map.set(a.id, a));
        const merged = Array.from(map.values());
        setAppointments(merged);
        localStorage.setItem('athena_crm_appointments', JSON.stringify(merged));
        setLoading(false);
        return;
      }
    } catch (_) {
      // Falha silenciosa de rede ou rota aguardando deploy
    } finally {
      setLoading(false);
    }

    if (localApts.length > 0) {
      setAppointments(localApts);
    }
  };

  useEffect(() => {
    loadAppointments();
  }, [currentDate]);

  // Carrega aniversários da equipe para exibição na Agenda
  useEffect(() => {
    async function loadTeamMembers() {
      try {
        const res = await crmApiFetch('/crm/team');
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data.data) ? data.data : (Array.isArray(data) ? data : []);
          setTeamMembers(list);
        }
      } catch (_) {}
    }
    loadTeamMembers();
  }, []);

  // Navegação no tempo
  const handlePrev = () => {
    const d = new Date(currentDate);
    if (viewMode === 'mensal') d.setMonth(d.getMonth() - 1);
    else if (viewMode === 'semanal') d.setDate(d.getDate() - 7);
    else d.setDate(d.getDate() - 1);
    setCurrentDate(d);
  };

  const handleNext = () => {
    const d = new Date(currentDate);
    if (viewMode === 'mensal') d.setMonth(d.getMonth() + 1);
    else if (viewMode === 'semanal') d.setDate(d.getDate() + 7);
    else d.setDate(d.getDate() + 1);
    setCurrentDate(d);
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Abrir modal de criação pré-preenchido com a data/hora clicada (Igual ao Google Agenda)
  const openQuickCreate = (targetDate, targetHour = 10) => {
    if (!canSchedule) return;
    const dStr = targetDate instanceof Date ? ymdLocal(targetDate) : targetDate;
    const startHourStr = String(targetHour).padStart(2, '0') + ':00';
    const endHourStr = String(Math.min(23, targetHour + 1)).padStart(2, '0') + ':00';

    setNewEvent({
      title: '',
      customer_id: '',
      description: '',
      date: dStr,
      start_time: startHourStr,
      end_time: endHourStr,
      type: 'visita',
      location: ''
    });
    setShowEventModal(true);
  };

  // Rodada completa agora (o servidor já sincroniza sozinho a cada alteração e a cada 10 minutos)
  const handleSyncGoogle = async () => {
    if (!canUseAgendaSync) return;
    setSyncingGoogle(true);
    try {
      const res = await crmApiFetch('/crm/appointments/sync-google', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setGoogleNotice('');
        setGoogleSyncSuccess(true);
        setTimeout(() => setGoogleSyncSuccess(false), 3500);
      } else {
        setGoogleNotice(json?.error || 'Falha ao sincronizar com o Google.');
      }
    } catch (_) {
      setGoogleNotice('Falha ao sincronizar com o Google.');
    } finally {
      setSyncingGoogle(false);
      refreshGoogleStatus();
    }
  };

  const handleDirectGoogleSync = () => {
    if (!googleAccessToken) {
      handleConnectGoogleOAuth();
      return;
    }
    handleSyncGoogle();
  };

  // Criar Agendamento com salvamento local instantâneo e sincronização
  const handleCreateEvent = async (e) => {
    e.preventDefault();
    const startDateTime = `${newEvent.date}T${newEvent.start_time}:00Z`;
    const endDateTime = `${newEvent.date}T${newEvent.end_time}:00Z`;

    const createdObj = {
      id: `apt_${Date.now()}`,
      title: newEvent.title,
      description: newEvent.description,
      start_time: startDateTime,
      end_time: endDateTime,
      type: newEvent.type,
      location: newEvent.location,
      created_at: new Date().toISOString()
    };

    // Atualiza estado e localStorage imediatamente para resposta de 0ms
    setAppointments(prev => [createdObj, ...prev.filter(a => a.id !== createdObj.id)]);
    try {
      const stored = localStorage.getItem('athena_crm_appointments');
      const list = stored ? JSON.parse(stored) : [];
      list.unshift(createdObj);
      localStorage.setItem('athena_crm_appointments', JSON.stringify(list));
    } catch (_) {}

    // Auto-Sync em segundo plano para o Google Agenda do usuário conectado (espelho em tempo real)
    autoSyncEventToGoogle(createdObj).then(synced => {
      if (synced?.google_event_id) {
        setAppointments(prev => prev.map(a => a.id === synced.id ? synced : a));
      }
    }).catch(() => {});

    setShowEventModal(false);
    setNewEvent({
      title: '',
      customer_id: '',
      description: '',
      date: ymdLocal(new Date()),
      start_time: '10:00',
      end_time: '11:00',
      type: 'visita',
      location: ''
    });

    // Envia para o Supabase via API
    try {
      await crmApiFetch('/crm/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createdObj)
      });
    } catch (_) {}
  };

  // Abrir Modal de Detalhes do Agendamento
  const handleOpenAppointmentDetails = (apt) => {
    setSelectedAppointment(apt);
    const startDate = apt.start_time ? apt.start_time.slice(0, 10) : ymdLocal(new Date());
    const startH = apt.start_time ? apt.start_time.slice(11, 16) : '10:00';
    const endH = apt.end_time ? apt.end_time.slice(11, 16) : '11:00';

    setEditForm({
      title: apt.title || '',
      type: apt.type || 'visita',
      date: apt.date || startDate,
      start_time: startH,
      end_time: endH,
      location: apt.location || '',
      description: apt.description || ''
    });
    setIsEditingAppointment(false);
  };

  // Salvar Edição do Agendamento
  const handleSaveAppointmentEdit = async (e) => {
    e.preventDefault();
    if (!selectedAppointment) return;

    const startDateTime = `${editForm.date}T${editForm.start_time}:00Z`;
    const endDateTime = `${editForm.date}T${editForm.end_time}:00Z`;

    const updatedObj = {
      ...selectedAppointment,
      title: editForm.title,
      type: editForm.type,
      start_time: startDateTime,
      end_time: endDateTime,
      location: editForm.location,
      description: editForm.description,
      updated_at: new Date().toISOString()
    };

    setAppointments(prev => prev.map(a => a.id === updatedObj.id ? updatedObj : a));
    try {
      const stored = localStorage.getItem('athena_crm_appointments');
      const list = stored ? JSON.parse(stored) : [];
      const updatedList = list.map(a => a.id === updatedObj.id ? updatedObj : a);
      localStorage.setItem('athena_crm_appointments', JSON.stringify(updatedList));
    } catch (_) {}

    setSelectedAppointment(updatedObj);
    setIsEditingAppointment(false);

    // Auto-Sync em segundo plano para atualizar no Google Agenda do usuário conectado
    autoSyncEventToGoogle(updatedObj).then(synced => {
      if (synced?.google_event_id) {
        setAppointments(prev => prev.map(a => a.id === synced.id ? synced : a));
      }
    }).catch(() => {});

    try {
      await crmApiFetch(`/crm/appointments/${updatedObj.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedObj)
      });
    } catch (_) {}
  };

  // Excluir Agendamento
  const handleDeleteAppointment = async (id) => {
    if (!id) return;
    const targetApt = appointments.find(a => a.id === id);

    setAppointments(prev => prev.filter(a => a.id !== id));
    try {
      const stored = localStorage.getItem('athena_crm_appointments');
      const list = stored ? JSON.parse(stored) : [];
      const filtered = list.filter(a => a.id !== id);
      localStorage.setItem('athena_crm_appointments', JSON.stringify(filtered));
    } catch (_) {}

    setSelectedAppointment(null);
    setIsEditingAppointment(false);

    // Remove do Google Agenda em segundo plano caso possua ID sincronizado
    if (targetApt?.google_event_id) {
      autoRemoveEventFromGoogle(targetApt.google_event_id).catch(() => {});
    }

    try {
      await crmApiFetch(`/crm/appointments/${id}`, { method: 'DELETE' });
    } catch (_) {}
  };

  // Helper para formatar o título do mês e ano
  const monthYearLabel = currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const capitalizedMonthYear = monthYearLabel.charAt(0).toUpperCase() + monthYearLabel.slice(1);

  // Calcula dias da semana atual
  const getDaysOfWeek = (date) => {
    const startOfWeek = new Date(date);
    const day = startOfWeek.getDay();
    const diff = startOfWeek.getDate() - day;
    startOfWeek.setDate(diff);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const nextDay = new Date(startOfWeek);
      nextDay.setDate(startOfWeek.getDate() + i);
      days.push(nextDay);
    }
    return days;
  };

  const weekDays = getDaysOfWeek(currentDate);

  // Posição percentual da linha vermelha (horário atual)
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const redLineTopPercent = (currentMinutes / 1440) * 100;

  const isToday = (d) => {
    const today = new Date();
    return d.getDate() === today.getDate() &&
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear();
  };

  const HOURS = Array.from({ length: 24 }, (_, i) => i);

  // Helper para dias do mês na visão Mensal
  const getDaysInMonth = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();

    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let i = 1; i <= totalDays; i++) {
      days.push(new Date(year, month, i));
    }
    return days;
  };

  const monthGridDays = getDaysInMonth();

  // Se houver uma ficha de cliente selecionada, exibe a CustomerProfilePage dedicada completa com retorno perfeito para a Agenda
  if (activeCustomerProfile) {
    return (
      <CustomerProfilePage
        customer={activeCustomerProfile}
        onBack={() => {
          setActiveCustomerProfile(null);
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('clienteId');
            url.searchParams.delete('customerId');
            url.searchParams.delete('id');
            window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
          } catch (_) {}
        }}
        onCustomerUpdated={(updated) => {
          setActiveCustomerProfile(updated);
          setAppointments(prev => prev.map(a => {
            if (a.customer_id === updated.id) {
              return { ...a, customer_name: updated.name, customer_fantasy: updated.fantasy_name };
            }
            return a;
          }));
        }}
      />
    );
  }

  return (
    <div className={`flex-1 flex flex-col h-full overflow-hidden select-none ${
      isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
    }`}>
      {/* ============================================================ */}
      {/* GOOGLE CALENDAR HEADER                                       */}
      {/* ============================================================ */}
      <div className={`px-4 sm:px-6 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${
        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
      }`}>
        {/* Esquerda: Logo, Hoje, Setas e Mês/Ano */}
        <div className="flex items-center gap-2 sm:gap-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-500 font-bold">
              <CalendarIcon className="w-4 h-4" />
            </div>
            <span className={`font-black text-base hidden md:inline ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Agenda Comercial
            </span>
          </div>

          <button
            type="button"
            onClick={handleToday}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
              isDark 
                ? 'bg-slate-950 border-slate-700 hover:bg-slate-800 text-slate-200' 
                : 'bg-slate-100 border-slate-300 hover:bg-slate-200 text-slate-700'
            }`}
          >
            Hoje
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrev}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                isDark ? 'border-slate-800 hover:bg-slate-800 text-slate-300' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
              }`}
              title="Anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                isDark ? 'border-slate-800 hover:bg-slate-800 text-slate-300' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
              }`}
              title="Próximo"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h2 className={`font-extrabold text-sm sm:text-base capitalize ${isDark ? 'text-white' : 'text-slate-900'}`}>
            {capitalizedMonthYear}
          </h2>
        </div>

        {/* Direita: Botão Google Sync, Seletor de Visão e Novo Evento */}
        <div className="flex items-center gap-2.5">
          {/* BOTÃO PARA CONEXÃO/STATUS DO GOOGLE AGENDA PESSOAL (apenas usuários com permissão de Agenda) */}
          {canUseAgendaSync && (
            <div className="flex items-center gap-1.5">
              {googleAccessToken && (
                <button
                  type="button"
                  onClick={() => handleGoogleScope(googleSyncScope === 'mine' ? 'all' : 'mine')}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition ${
                    googleSyncScope === 'mine'
                      ? (isDark ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-amber-50 text-amber-800 border-amber-200')
                      : (isDark ? 'bg-slate-900 text-slate-300 border-slate-700' : 'bg-white text-slate-700 border-slate-300')
                  }`}
                  title="Escolha se vão para o seu Google só as suas visitas ou as de toda a equipe"
                >
                  {googleSyncScope === 'mine' ? 'Só minhas visitas' : 'Toda equipe'}
                </button>
              )}
              <button
                type="button"
                onClick={handleDirectGoogleSync}
                disabled={syncingGoogle}
            className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-xs ${
              googleSyncSuccess
                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                : googleAccessToken
                ? (isDark ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20' : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100')
                : (isDark 
                    ? 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700' 
                    : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300')
            }`}
            title={googleAccessToken
              ? `Conta Google: ${googleAccount}. Cada visita criada, editada ou apagada vai para o Google automaticamente, sem precisar abrir o CRM.${googleStatus.last_sync_at ? ` Última atualização: ${new Date(googleStatus.last_sync_at).toLocaleString('pt-BR')}.` : ''} Clique para atualizar agora.`
              : googleStatus.needs_reconnect ? 'O acesso ao Google foi revogado. Clique para conectar de novo.'
              : 'Clique para conectar sua conta Google (uma vez só) e ativar a sincronização automática'}
          >
            {syncingGoogle ? (
              <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
            ) : googleSyncSuccess ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : googleAccessToken ? (
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22 6c0-1.1-.9-2-2-2h-3V2h-2v2H9V2H7v2H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6z"/>
                <path fill="#34A853" d="M4 22h16c1.1 0 2-.9 2-2V9H2v11c0 1.1.9 2 2 2z"/>
                <path fill="#FBBC05" d="M2 9h20V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v3z"/>
                <path fill="#EA4335" d="M7 2v4H5V2h2zm10 0v4h-2V2h2z"/>
              </svg>
            )}
            <span className="hidden sm:inline">
              {syncingGoogle 
                ? 'Sincronizando...' 
                : (googleSyncSuccess 
                    ? 'Google Agenda Atualizado!' 
                    : (googleAccessToken ? 'Google Agenda conectado' : (googleStatus.needs_reconnect ? 'Reconectar Google Agenda' : 'Conectar Google Agenda')))}
            </span>
          </button>
              {googleAccessToken && (
                <button
                  type="button"
                  onClick={handleDisconnectGoogle}
                  className={`px-2 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${isDark ? 'text-slate-400 hover:text-red-300' : 'text-slate-500 hover:text-red-600'}`}
                  title="Desconectar a Agenda Google (os eventos já criados ficam no Google)"
                >
                  Desconectar
                </button>
              )}
              {(googleNotice || googleStatus.last_error) && (
                <span role="status" className={`max-w-xs text-[11px] font-semibold ${googleNotice && !googleStatus.last_error && googleAccessToken ? 'text-emerald-500' : 'text-amber-500'}`}>
                  {googleNotice || `Google: ${googleStatus.last_error}`}
                </span>
              )}
            </div>
          )}

          {/* Seletor Mensal / Semanal / Diário */}
          <div className={`flex items-center p-0.5 rounded-xl border ${
            isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}>
            {['mensal', 'semanal', 'diario'].map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`px-3 py-1 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${
                  viewMode === mode
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : isDark 
                      ? 'text-slate-400 hover:text-white' 
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                {mode === 'diario' ? 'Diário' : mode}
              </button>
            ))}
          </div>

          {/* Botão Novo Agendamento */}
          {canSchedule && (
          <button
            type="button"
            onClick={() => openQuickCreate(new Date(), 10)}
            className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 transition cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Agendar Visita</span>
          </button>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* CORPO DA AGENDA: SEMANAL / DIÁRIO                            */}
      {/* 100% LARGURA TOTAL NO MODO DIÁRIO E TEMA CLARO PERFEITO      */}
      {/* ============================================================ */}
      {viewMode === 'semanal' || viewMode === 'diario' ? (
        <div className="flex-1 flex flex-col overflow-hidden min-h-0 w-full">
          <div className="flex-1 flex flex-col overflow-hidden w-full">
            {/* Header dos Dias da Semana */}
            <div className={`flex border-b shrink-0 text-xs ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100/90 border-slate-200'
            }`}>
              {/* Espaço das horas */}
              <div className={`w-14 sm:w-16 shrink-0 border-r ${
                isDark ? 'border-slate-800/80 bg-slate-950' : 'border-slate-200 bg-slate-50'
              }`} />

              {/* Colunas dos Dias */}
              <div className={`flex-1 grid grid-flow-col auto-cols-fr divide-x ${
                isDark ? 'divide-slate-800' : 'divide-slate-200'
              }`}>
                {(viewMode === 'semanal' ? weekDays : [currentDate]).map((d, i) => {
                  const today = isToday(d);
                  return (
                    <div 
                      key={i} 
                      onClick={() => openQuickCreate(d, 10)}
                      className={`p-2 text-center transition cursor-pointer ${
                        isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-200/50'
                      } ${today ? (isDark ? 'bg-amber-500/10' : 'bg-amber-500/10') : ''}`}
                      title={canSchedule ? 'Clique para adicionar agendamento neste dia' : undefined}
                    >
                      <div className={`text-[10px] uppercase font-extrabold ${
                        isDark ? 'text-slate-400' : 'text-slate-600'
                      }`}>
                        {d.toLocaleDateString('pt-BR', { weekday: viewMode === 'diario' ? 'long' : 'short' })}
                      </div>
                      <div className="mt-0.5 flex justify-center">
                        <span className={`w-7 h-7 rounded-full flex items-center justify-center font-black text-xs ${
                          today
                            ? 'bg-amber-500 text-slate-950 shadow-md ring-2 ring-amber-400'
                            : isDark ? 'text-slate-200 hover:bg-slate-800' : 'text-slate-800 hover:bg-slate-200'
                        }`}>
                          {d.getDate()}
                        </span>
                      </div>
                      {/* Aniversariantes no Topo do Cabeçalho */}
                      {getBirthdaysForDate(d, teamMembers).map((bUser, idx) => (
                        <div 
                          key={`hb_${bUser.id || idx}`}
                          className="mt-1 px-1.5 py-0.5 rounded-full bg-pink-500/15 border border-pink-500/30 text-[9px] font-extrabold text-pink-400 flex items-center justify-center gap-1 mx-auto max-w-[95%] truncate shadow-xs"
                          title={`🎂 Aniversário de ${bUser.name}!`}
                        >
                          <span>🎂</span>
                          <span className="truncate">{bUser.name}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Grade de 24 Horas com Rolagem e Linha Vermelha Viva */}
            <div className={`flex-1 overflow-y-auto relative min-h-0 flex ${
              isDark ? 'bg-slate-950' : 'bg-white'
            }`}>
              {/* Coluna Horária Fixa (00:00 às 23:00) */}
              <div className={`w-14 sm:w-16 shrink-0 border-r divide-y divide-transparent z-10 select-none ${
                isDark ? 'border-slate-800/80 bg-slate-950 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}>
                {HOURS.map((h) => (
                  <div key={h} className="h-14 pr-2 text-right text-[10px] font-mono font-semibold -mt-2">
                    {String(h).padStart(2, '0')}:00
                  </div>
                ))}
              </div>

              {/* Área das Colunas com a Linha Vermelha */}
              <div className={`flex-1 relative grid grid-flow-col auto-cols-fr divide-x ${
                isDark ? 'divide-slate-800' : 'divide-slate-200'
              }`}>
                {/* LINHA VERMELHA EM TEMPO REAL INDICANDO HORÁRIO ATUAL */}
                <div 
                  className="absolute left-0 right-0 border-t-2 border-red-500 z-30 pointer-events-none flex items-center"
                  style={{ top: `${redLineTopPercent}%` }}
                >
                  <div className="w-3 h-3 rounded-full bg-red-500 -ml-1.5 shadow-md shadow-red-500/50" />
                </div>

                {(viewMode === 'semanal' ? weekDays : [currentDate]).map((d, colIdx) => {
                  const today = isToday(d);
                  const dayDateStr = ymdLocal(d);
                  const dayAppointments = appointments.filter(a => a.start_time && a.start_time.startsWith(dayDateStr));

                  return (
                    <div 
                      key={colIdx} 
                      className={`relative ${today ? (isDark ? 'bg-amber-500/5' : 'bg-amber-50/40') : ''}`}
                    >
                      {/* Banner de Aniversário no Topo do Dia */}
                      {getBirthdaysForDate(d, teamMembers).map((bUser, idx) => (
                        <div 
                          key={`col_b_${bUser.id || idx}`}
                          className="sticky top-0 z-20 px-2 py-1 bg-gradient-to-r from-pink-500/20 via-purple-500/20 to-amber-500/15 border-b border-pink-500/40 backdrop-blur-xs flex items-center justify-center gap-1 text-[11px] font-black text-pink-400 shadow-xs"
                          title={`Hoje é o aniversário de ${bUser.name}!`}
                        >
                          <span>🎂</span>
                          <span className="truncate">Hoje é níver de {bUser.name}! 🎉</span>
                        </div>
                      ))}

                      {/* Slots Horários Clicáveis para abrir o modal pré-preenchido */}
                      {HOURS.map((h) => (
                        <div 
                          key={h} 
                          onClick={() => openQuickCreate(d, h)}
                          className={`h-14 border-b transition cursor-pointer ${
                            isDark ? 'border-slate-800/60 hover:bg-amber-500/5' : 'border-slate-200 hover:bg-amber-50'
                          }`}
                          title={canSchedule ? `Agendar para as ${String(h).padStart(2, '0')}:00` : undefined}
                        />
                      ))}

                      {/* Cards de Eventos Posicionados */}
                      {dayAppointments.map((apt) => {
                        const start = new Date(apt.start_time);
                        const startHour = start.getUTCHours() || 10;
                        const topPos = startHour * 56 + 4;

                        let badgeColor = 'bg-amber-500 text-slate-950 border-amber-400 shadow-amber-500/10';
                        if (apt.type === 'treinamento') badgeColor = 'bg-blue-600 text-white border-blue-500 shadow-blue-500/10';
                        if (apt.type === 'reuniao') badgeColor = 'bg-purple-600 text-white border-purple-500 shadow-purple-500/10';
                        if (apt.type === 'visita_tecnica' || apt.source === 'subscription') {
                          badgeColor = 'bg-orange-500 text-slate-950 border-orange-400 shadow-orange-500/10';
                        }

                        return (
                          <div
                            key={apt.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenAppointmentDetails(apt);
                            }}
                            className={`absolute left-1.5 right-1.5 rounded-xl p-2.5 text-xs font-bold shadow-md border overflow-hidden transition hover:scale-[1.01] hover:brightness-110 cursor-pointer z-20 ${badgeColor}`}
                            style={{ top: `${topPos}px`, height: '52px' }}
                            title={`Clique para ver detalhes, editar ou excluir:\n${apt.title}\n${apt.description || ''}\n${apt.location || ''}`}
                          >
                            <div className="flex items-center justify-between text-[10px] opacity-90 mb-0.5">
                              <span className="flex items-center gap-1 font-mono font-bold">
                                <Clock className="w-3 h-3" />
                                {apt.start_time.slice(11, 16)}
                              </span>
                              <div className="flex items-center gap-1">
                                {(apt.type === 'visita_tecnica' || apt.source === 'subscription') && <Wrench className="w-2.5 h-2.5" />}
                                <span className="capitalize text-[9px] uppercase tracking-wider font-extrabold">
                                  {apt.type === 'visita_tecnica' ? 'Visita Técnica' : apt.type}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenCustomerDossier(apt);
                                  }}
                                  className="p-0.5 rounded bg-black/15 hover:bg-black/35 text-current transition cursor-pointer"
                                  title="Abrir ficha completa do cliente"
                                >
                                  <User className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            </div>
                            <div className="truncate font-black text-xs leading-tight">
                              {(() => {
                                const titleParts = (apt.title || '').split(':');
                                if (titleParts.length > 1) {
                                  const prefix = titleParts[0].trim();
                                  const clientName = titleParts.slice(1).join(':').trim();
                                  return (
                                    <span className="truncate block">
                                      <span className="opacity-80 font-medium">{prefix}: </span>
                                      <span
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleOpenCustomerDossier(apt);
                                        }}
                                        className="hover:underline underline-offset-2 decoration-dotted font-black cursor-pointer"
                                        title="Clique para abrir a ficha do cliente"
                                      >
                                        {clientName}
                                      </span>
                                    </span>
                                  );
                                }
                                return (
                                  <span
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenCustomerDossier(apt);
                                    }}
                                    className="hover:underline underline-offset-2 decoration-dotted font-black cursor-pointer truncate block"
                                    title="Clique para abrir a ficha do cliente"
                                  >
                                    {apt.title}
                                  </span>
                                );
                              })()}
                            </div>
                            {apt.location && (
                              <div className="text-[10px] truncate opacity-90 flex items-center gap-1 mt-0.5">
                                <MapPin className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{apt.location}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ============================================================ */
        /* VISÃO MENSAL (CLIQUE NO QUADRADO ABRE NOVO EVENTO)           */
        /* ============================================================ */
        <div className={`flex-1 overflow-y-auto p-4 min-h-0 ${isDark ? 'bg-slate-950' : 'bg-slate-50'}`}>
          <div className="grid grid-cols-7 gap-2">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => (
              <div key={d} className={`p-2 text-center text-xs font-black uppercase ${
                isDark ? 'text-slate-400' : 'text-slate-600'
              }`}>
                {d}
              </div>
            ))}

            {monthGridDays.map((dObj, i) => {
              if (!dObj) {
                return (
                  <div key={i} className="min-h-[90px] p-2 rounded-xl border border-transparent opacity-30" />
                );
              }

              const isCurr = isToday(dObj);
              const dateStr = ymdLocal(dObj);
              const dayApts = appointments.filter(a => a.start_time && a.start_time.startsWith(dateStr));

              return (
                <div
                  key={i}
                  onClick={() => openQuickCreate(dObj, 10)}
                  className={`min-h-[95px] p-2.5 rounded-xl border flex flex-col justify-between transition cursor-pointer ${
                    isDark 
                      ? 'bg-slate-900/60 border-slate-800 hover:border-amber-500/60 hover:bg-slate-800/50' 
                      : 'bg-white border-slate-200 hover:border-amber-400 hover:bg-amber-50/50 shadow-xs'
                  } ${isCurr ? 'ring-2 ring-amber-500 bg-amber-500/5' : ''}`}
                  title={canSchedule ? 'Clique para adicionar agendamento neste dia' : undefined}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-black ${
                      isCurr ? 'text-amber-500' : isDark ? 'text-slate-300' : 'text-slate-800'
                    }`}>
                      {dObj.getDate()}
                    </span>
                    {getBirthdaysForDate(dObj, teamMembers).length > 0 && (
                      <span className="text-xs" title="Aniversário de funcionário da equipe">🎂</span>
                    )}
                  </div>

                  {/* Lista de aniversários e eventos no dia */}
                  <div className="space-y-1 mt-1 overflow-hidden">
                    {/* Aniversariantes da Equipe */}
                    {getBirthdaysForDate(dObj, teamMembers).map((bUser, idx) => (
                      <div
                        key={`bday_${bUser.id || idx}`}
                        onClick={(e) => e.stopPropagation()}
                        className="px-1.5 py-0.5 bg-gradient-to-r from-pink-500/20 via-purple-500/20 to-amber-500/15 border border-pink-500/35 text-pink-400 dark:text-pink-300 text-[10px] font-black rounded-md truncate shadow-xs flex items-center gap-1 cursor-default"
                        title={`🎂 Aniversário de ${bUser.name}!`}
                      >
                        <span className="text-[10px]">🎂</span>
                        <span className="truncate">{bUser.name}</span>
                      </div>
                    ))}

                    {/* Agendamentos Comerciais */}
                    {dayApts.slice(0, 3).map((apt) => (
                      <div 
                        key={apt.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenAppointmentDetails(apt);
                        }}
                        className="p-1 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold rounded-md truncate shadow-xs cursor-pointer transition hover:scale-[1.02] flex items-center justify-between gap-1 group/mcard"
                        title="Clique no nome para abrir a ficha do cliente ou no card para detalhes do agendamento"
                      >
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenCustomerDossier(apt);
                          }}
                          className="truncate hover:underline cursor-pointer flex-1 font-bold"
                          title="Clique para abrir a ficha do cliente"
                        >
                          {apt.title}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenCustomerDossier(apt);
                          }}
                          className="opacity-0 group-hover/mcard:opacity-100 p-0.5 rounded bg-black/20 hover:bg-black/40 text-slate-950 transition shrink-0 cursor-pointer"
                          title="Abrir ficha completa do cliente"
                        >
                          <User className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                    {dayApts.length > 3 && (
                      <span className="text-[9px] text-amber-500 font-bold block">
                        +{dayApts.length - 3} mais
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: DETALHES / EDIÇÃO / EXCLUSÃO DE AGENDAMENTO           */}
      {/* ============================================================ */}
      {selectedAppointment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs select-none">
          <div className={`w-full max-w-lg rounded-2xl border shadow-2xl p-6 flex flex-col max-h-[90vh] overflow-hidden ${
            isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            {/* Header */}
            <div className={`flex items-center justify-between pb-3 border-b mb-4 shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  selectedAppointment.type === 'treinamento' 
                    ? 'bg-blue-500/20 text-blue-400' 
                    : selectedAppointment.type === 'reuniao'
                    ? 'bg-purple-500/20 text-purple-400'
                    : 'bg-amber-500/20 text-amber-500'
                }`}>
                  <CalendarIcon className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-base truncate max-w-xs">
                    {isEditingAppointment ? 'Editar Agendamento' : (
                      <button
                        type="button"
                        onClick={() => {
                          const apt = selectedAppointment;
                          setSelectedAppointment(null);
                          handleOpenCustomerDossier(apt);
                        }}
                        className="hover:underline hover:text-amber-400 text-left truncate flex items-center gap-1.5 cursor-pointer"
                        title="Clique para abrir a ficha completa do cliente"
                      >
                        <span className="truncate">{selectedAppointment.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      </button>
                    )}
                  </h3>
                  <span className="text-[10px] uppercase font-extrabold tracking-wider opacity-75 flex items-center gap-2">
                    <span>{selectedAppointment.type === 'visita_tecnica' ? 'Visita Técnica' : (selectedAppointment.type || 'Visita')}</span>
                    {selectedAppointment.subscription_id && onNavigate && (
                      <button
                        type="button"
                        onClick={() => {
                          const subId = selectedAppointment.subscription_id;
                          setSelectedAppointment(null);
                          onNavigate(`/assinaturas/${subId}`);
                        }}
                        className="px-2 py-0.5 rounded-md bg-orange-500/20 text-orange-400 border border-orange-500/30 hover:bg-orange-500/30 cursor-pointer"
                      >
                        Abrir Assinatura ↗
                      </button>
                    )}
                  </span>
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => setSelectedAppointment(null)}
                className={`p-1.5 rounded-lg ${
                  isDark ? 'hover:bg-slate-800 text-slate-400 hover:text-white' : 'hover:bg-slate-100 text-slate-500 hover:text-slate-900'
                }`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Conteúdo */}
            {isEditingAppointment ? (
              /* Formulário de Edição */
              <form onSubmit={handleSaveAppointmentEdit} className="space-y-3 overflow-y-auto pr-1">
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">
                    Título do Compromisso *
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.title}
                    onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                    }`}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 mb-1">
                      Data *
                    </label>
                    <input
                      type="date"
                      required
                      value={editForm.date}
                      onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                        isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 mb-1">
                      Tipo
                    </label>
                    <select
                      value={editForm.type}
                      onChange={(e) => setEditForm({ ...editForm, type: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                        isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                      }`}
                    >
                      <option value="visita">Visita Comercial</option>
                      <option value="treinamento">Treinamento</option>
                      <option value="reuniao">Reunião Interna</option>
                      <option value="instalacao">Instalação Técnica</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 mb-1">
                      Horário Início *
                    </label>
                    <input
                      type="time"
                      required
                      value={editForm.start_time}
                      onChange={(e) => setEditForm({ ...editForm, start_time: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                        isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 mb-1">
                      Horário Término
                    </label>
                    <input
                      type="time"
                      required
                      value={editForm.end_time}
                      onChange={(e) => setEditForm({ ...editForm, end_time: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                        isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">
                    Endereço / Localização
                  </label>
                  <input
                    type="text"
                    value={editForm.location}
                    onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                    placeholder="Ex: SIA Trecho 3 Lote 620"
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">
                    Pauta / Observações
                  </label>
                  <textarea
                    rows={2}
                    value={editForm.description}
                    onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border text-xs outline-none resize-none ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500'
                    }`}
                  />
                </div>

                <div className={`mt-4 pt-3 border-t flex justify-end gap-2 ${
                  isDark ? 'border-slate-800' : 'border-slate-200'
                }`}>
                  <button
                    type="button"
                    onClick={() => setIsEditingAppointment(false)}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20"
                  >
                    Salvar Alterações
                  </button>
                </div>
              </form>
            ) : (
              /* Visualização de Detalhes */
              <div className="space-y-4 overflow-y-auto pr-1">
                {/* Card de Acesso Direto à Ficha do Cliente */}
                <div className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                  isDark ? 'bg-amber-500/10 border-amber-500/25' : 'bg-amber-50 border-amber-200'
                }`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-bold shrink-0 shadow-xs">
                      <User className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase font-extrabold text-amber-500 tracking-wider">
                        Cliente Vinculado
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const apt = selectedAppointment;
                          setSelectedAppointment(null);
                          handleOpenCustomerDossier(apt);
                        }}
                        className="text-xs font-black truncate hover:underline hover:text-amber-400 text-left flex items-center gap-1.5 transition cursor-pointer"
                        title="Clique para abrir a ficha completa do cliente"
                      >
                        <span className="truncate">
                          {(() => {
                            if (selectedAppointment.customer_name) return selectedAppointment.customer_name;
                            if (selectedAppointment.customer_fantasy) return selectedAppointment.customer_fantasy;
                            const parts = (selectedAppointment.title || '').split(':');
                            return parts.length > 1 ? parts.slice(1).join(':').trim() : (selectedAppointment.title || 'Ver Ficha do Cliente');
                          })()}
                        </span>
                        <ExternalLink className="w-3 h-3 shrink-0 text-amber-500" />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const apt = selectedAppointment;
                      setSelectedAppointment(null);
                      handleOpenCustomerDossier(apt);
                    }}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 transition shrink-0 shadow-xs cursor-pointer"
                    title="Abrir a ficha completa do cliente"
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>Abrir Ficha</span>
                  </button>
                </div>

                {/* Horário e Data */}
                <div className={`p-3.5 rounded-xl border flex items-center gap-3 ${
                  isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                }`}>
                  <Clock className="w-5 h-5 text-amber-500 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-slate-200">
                      {selectedAppointment.start_time?.slice(0, 10)} às {selectedAppointment.start_time?.slice(11, 16)} - {selectedAppointment.end_time?.slice(11, 16) || '11:00'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Horário comercial agendado
                    </div>
                  </div>
                </div>

                {/* Localização com Botão Google Maps */}
                {selectedAppointment.location && (
                  <div className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                    isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}>
                    <div className="flex items-start gap-2.5 min-w-0">
                      <MapPin className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">Endereço</div>
                        <div className="text-xs text-slate-400 truncate">{selectedAppointment.location}</div>
                      </div>
                    </div>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedAppointment.location)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 text-[11px] font-bold shrink-0 flex items-center gap-1 transition"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Maps
                    </a>
                  </div>
                )}

                {/* Descrição / Pauta */}
                {selectedAppointment.description && (
                  <div className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
                    isDark ? 'bg-slate-950/60 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}>
                    <div className="text-[10px] uppercase font-extrabold text-slate-500 mb-1">Pauta / Observações</div>
                    <p className="whitespace-pre-wrap">{selectedAppointment.description}</p>
                  </div>
                )}

                {/* Rodapé de Ações */}
                <div className={`pt-4 border-t flex flex-wrap items-center justify-between gap-2 ${
                  isDark ? 'border-slate-800' : 'border-slate-200'
                }`}>
                  <button
                    type="button"
                    onClick={() => handleDeleteAppointment(selectedAppointment.id)}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-red-400 hover:text-red-300 hover:bg-red-500/10 border border-red-500/20 transition flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir
                  </button>

                  <div className="flex items-center gap-2">
                    <a
                      href={buildGoogleCalendarUrl(selectedAppointment)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1.5 transition shadow-xs"
                      title="Adicionar diretamente ao seu Google Agenda"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Google Agenda
                    </a>

                    <button
                      type="button"
                      onClick={() => setIsEditingAppointment(true)}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 transition shadow-md shadow-amber-500/20"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: NOVO AGENDAMENTO DE VISITA                            */}
      {/* ============================================================ */}
      {showEventModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs select-none">
          <div className={`w-full max-w-md rounded-2xl border shadow-2xl p-6 ${
            isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className={`flex items-center justify-between pb-3 border-b mb-4 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}>
              <h3 className="font-black text-base">Agendar Compromisso / Visita</h3>
              <button 
                type="button" 
                onClick={() => setShowEventModal(false)}
                className={`p-1 rounded-lg ${
                  isDark ? 'hover:bg-slate-800 text-slate-400 hover:text-white' : 'hover:bg-slate-100 text-slate-500 hover:text-slate-900'
                }`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateEvent} className="space-y-3">
              <div>
                <label className={`text-xs font-bold block mb-1 ${
                  isDark ? 'text-slate-400' : 'text-slate-700'
                }`}>
                  Título do Compromisso *
                </label>
                <input
                  type="text"
                  required
                  value={newEvent.title}
                  onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                  placeholder="Ex: Visita Técnica - Auto Mecânica Polara"
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none transition-colors ${
                    isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500 shadow-xs'
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={`text-xs font-bold block mb-1 ${
                    isDark ? 'text-slate-400' : 'text-slate-700'
                  }`}>
                    Data
                  </label>
                  <input
                    type="date"
                    value={newEvent.date}
                    onChange={(e) => setNewEvent({ ...newEvent, date: e.target.value })}
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none transition-colors ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500 shadow-xs'
                    }`}
                  />
                </div>
                <div>
                  <label className={`text-xs font-bold block mb-1 ${
                    isDark ? 'text-slate-400' : 'text-slate-700'
                  }`}>
                    Tipo
                  </label>
                  <select
                    value={newEvent.type}
                    onChange={(e) => setNewEvent({ ...newEvent, type: e.target.value })}
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none transition-colors cursor-pointer ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500 shadow-xs'
                    }`}
                  >
                    <option value="visita">Visita Comercial</option>
                    <option value="treinamento">Treinamento / Entrega</option>
                    <option value="reuniao">Reunião de Fechamento</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={`text-xs font-bold block mb-1 ${
                    isDark ? 'text-slate-400' : 'text-slate-700'
                  }`}>
                    Horário Início
                  </label>
                  <input
                    type="time"
                    value={newEvent.start_time}
                    onChange={(e) => setNewEvent({ ...newEvent, start_time: e.target.value })}
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none transition-colors ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500 shadow-xs'
                    }`}
                  />
                </div>
                <div>
                  <label className={`text-xs font-bold block mb-1 ${
                    isDark ? 'text-slate-400' : 'text-slate-700'
                  }`}>
                    Horário Término
                  </label>
                  <input
                    type="time"
                    value={newEvent.end_time}
                    onChange={(e) => setNewEvent({ ...newEvent, end_time: e.target.value })}
                    className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none transition-colors ${
                      isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500 shadow-xs'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className={`text-xs font-bold block mb-1 ${
                  isDark ? 'text-slate-400' : 'text-slate-700'
                }`}>
                  Endereço / Localização
                </label>
                <input
                  type="text"
                  value={newEvent.location}
                  onChange={(e) => setNewEvent({ ...newEvent, location: e.target.value })}
                  placeholder="Ex: Vicente Pires - Rua 03 Chácara 84"
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none transition-colors ${
                    isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-300 text-slate-900 focus:border-amber-500 shadow-xs'
                  }`}
                />
              </div>

              <div className={`pt-3 flex justify-end gap-2 border-t ${
                isDark ? 'border-slate-800' : 'border-slate-200'
              }`}>
                <button
                  type="button"
                  onClick={() => setShowEventModal(false)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold ${
                    isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition cursor-pointer shadow-md shadow-amber-500/20"
                >
                  Confirmar Agendamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Overlay de Carregamento da Ficha do Cliente */}
      {loadingCustomerDossier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs select-none">
          <div className={`px-5 py-4 rounded-2xl border shadow-2xl flex items-center gap-3 ${
            isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
            <span className="text-xs font-bold">Localizando e abrindo ficha do cliente...</span>
          </div>
        </div>
      )}
    </div>
  );
}