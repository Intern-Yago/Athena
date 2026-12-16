/**
 * Permissões por tela: ver a Agenda é separado de agendar visitas; padrão do cargo e exceção individual
 * valem para as telas novas (Funis, Produtos, Equipamentos, Radar, Tarefas da equipe).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { getSubscriptionPermissions, CONFIGURABLE_PERMISSION_KEYS } = require(path.join(__dirname, '..', '..', 'backend', 'crm', 'crmAuthMiddleware'));

test('administrativo vê a Agenda mas não agenda visitas (padrão)', () => {
  const p = getSubscriptionPermissions('administrativo');
  assert.equal(p.canViewAgenda, true);
  assert.equal(p.canScheduleVisits, false);
});

test('exceção antiga sem as chaves novas não esconde a Agenda', () => {
  const nathalia = { canAccessAI: false, canScheduleVisits: false, canAccessFinancial: true, canAccessTechnical: false, canManageContracts: true, canManageFinancial: true };
  const p = getSubscriptionPermissions('administrativo', nathalia, null);
  assert.equal(p.canViewAgenda, true);
  assert.equal(p.canScheduleVisits, false);
});

test('padrão do cargo e exceção controlam as telas', () => {
  assert.equal(getSubscriptionPermissions('tecnico').canViewFunnels, false);
  assert.equal(getSubscriptionPermissions('tecnico', {}, { canViewFunnels: true }).canViewFunnels, true);
  assert.equal(getSubscriptionPermissions('vendedor', { canViewRadar: false }, { canViewRadar: true }).canViewRadar, false);
});

test('as chaves novas podem ser salvas', () => {
  for (const k of ['canViewAgenda', 'canViewFunnels', 'canViewProducts', 'canViewEquipment', 'canViewRadar', 'canViewTeamTasks']) {
    assert.ok(CONFIGURABLE_PERMISSION_KEYS.includes(k), k);
  }
});
