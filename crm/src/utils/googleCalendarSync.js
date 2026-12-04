/**
 * Google Calendar Real-Time Auto-Sync Engine
 * Sincronização automática em tempo real com o Google Agenda pessoal do consultor.
 * Transforma a Agenda do Athena CRM em um espelho bidirecional transparente do Google Agenda.
 */

export function getGoogleToken() {
  try {
    return localStorage.getItem('athena_google_token') || null;
  } catch (_) {
    return null;
  }
}

export function getGoogleSyncScope() {
  try {
    return localStorage.getItem('athena_google_sync_scope') || 'mine';
  } catch (_) {
    return 'mine';
  }
}

export function shouldAutoSyncAppointment(appointment, { user = null, hasAssinaturasPerm = true, scope = null } = {}) {
  if (!appointment) return false;
  const isMaintenance = appointment.type === 'manutencao' || Boolean(appointment.subscription_id);
  if (isMaintenance && !hasAssinaturasPerm) {
    return false;
  }

  const effectiveScope = scope || getGoogleSyncScope();
  if (effectiveScope === 'all' || !user) return true;

  const userId = user.id ? String(user.id) : '';
  const userName = String(user.name || '').trim().toLowerCase();
  const techId = appointment.technician_id ? String(appointment.technician_id) : '';
  const techName = String(appointment.technician_name || '').trim().toLowerCase();
  const consultantId = appointment.consultant_id ? String(appointment.consultant_id) : '';
  const ownerId = appointment.user_id ? String(appointment.user_id) : '';

  if (techId) return techId === userId;
  if (techName && userName) return techName === userName || techName.includes(userName) || userName.includes(techName);
  if (consultantId) return consultantId === userId;
  if (ownerId) return ownerId === userId;
  return true;
}

/**
 * Cria ou atualiza automaticamente o evento no Google Agenda do usuário conectado
 * @param {Object} appointment Objeto do agendamento
 * @param {Object} options Opções de permissão e filtro ({ user, hasAssinaturasPerm, scope })
 * @returns {Promise<Object>} Agendamento enriquecido com google_event_id
 */
export async function autoSyncEventToGoogle(appointment, options = {}) {
  if (!appointment) return appointment;
  const token = getGoogleToken();
  if (!token) return appointment; // Usuário ainda não conectou a conta Google
  if (options && (options.user || options.hasAssinaturasPerm !== undefined || options.scope)) {
    if (!shouldAutoSyncAppointment(appointment, options)) {
      return appointment;
    }
  }

  try {
    const sDate = new Date(appointment.start_time);
    const eDate = appointment.end_time ? new Date(appointment.end_time) : new Date(sDate.getTime() + 60 * 60 * 1000);

    const eventPayload = {
      summary: appointment.title || 'Visita Comercial Athena',
      description: appointment.description || 'Agendamento sincronizado automaticamente via Athena CRM',
      location: appointment.location || 'Brasília - DF',
      start: { 
        dateTime: !isNaN(sDate.getTime()) ? sDate.toISOString() : new Date().toISOString() 
      },
      end: { 
        dateTime: !isNaN(eDate.getTime()) ? eDate.toISOString() : new Date(Date.now() + 3600000).toISOString() 
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 60 } // Notificação push/popup 1 hora antes
        ]
      }
    };

    let url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    let method = 'POST';

    if (appointment.google_event_id) {
      url = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(appointment.google_event_id)}`;
      method = 'PATCH';
    }

    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(eventPayload)
    });

    if (res.status === 401) {
      console.warn('[Google Sync] Token expirado ou revogado. Necessário reconectar.');
      localStorage.removeItem('athena_google_token');
      return appointment;
    }

    if (res.ok) {
      const gData = await res.json();
      if (gData && gData.id) {
        appointment.google_event_id = gData.id;

        // Atualiza no cache de agendamentos local
        try {
          const stored = localStorage.getItem('athena_crm_appointments');
          if (stored) {
            const list = JSON.parse(stored);
            const idx = list.findIndex(a => a.id === appointment.id);
            if (idx !== -1) {
              list[idx].google_event_id = gData.id;
              localStorage.setItem('athena_crm_appointments', JSON.stringify(list));
            }
          }
        } catch (_) {}
      }
    }
  } catch (err) {
    console.warn('[Google Sync] Falha silenciosa na sincronização em tempo real:', err.message);
  }

  return appointment;
}

/**
 * Remove automaticamente o evento do Google Agenda ao cancelar ou excluir visita
 * @param {string|Object} target google_event_id ou objeto appointment
 */
export async function autoRemoveEventFromGoogle(target) {
  if (!target) return;
  const token = getGoogleToken();
  if (!token) return;

  const googleEventId = typeof target === 'string' ? target : target.google_event_id;
  if (!googleEventId) return;

  try {
    await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(googleEventId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
  } catch (err) {
    console.warn('[Google Sync] Falha ao deletar evento do Google Agenda:', err.message);
  }
}
