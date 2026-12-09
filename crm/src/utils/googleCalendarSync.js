/**
 * Agenda Google: quem sincroniza é o servidor (backend/crm/googleCalendarService.js).
 * O navegador não guarda mais token do Google; estas funções só avisam o servidor quando uma visita
 * foi criada por um caminho que não passa pelas rotas de agenda (assinaturas, automações).
 */
import { crmApiFetch } from './api';

export async function autoSyncEventToGoogle(appointment) {
  if (!appointment?.id) return appointment;
  // pequeno atraso: a visita pode estar sendo gravada no mesmo instante
  setTimeout(() => {
    crmApiFetch(`/crm/appointments/${encodeURIComponent(appointment.id)}/google-sync`, { method: 'POST' }).catch(() => {});
  }, 1500);
  return appointment;
}

// Apagar/cancelar visita já atualiza o Google pelo servidor.
export async function autoRemoveEventFromGoogle() {}

export async function fetchGoogleStatus() {
  const res = await crmApiFetch('/crm/google/status');
  const json = await res.json().catch(() => ({}));
  return json?.data || { configured: false, connected: false };
}
