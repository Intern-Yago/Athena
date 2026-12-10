/**
 * Configurações do CRM editáveis pelo painel (admin/gestor), em vez de variáveis de ambiente.
 * Cada chave tem um valor padrão; o banco guarda só o que foi alterado.
 */
const { crmPool, recordAuditLog } = require('./db');

// Venda cruzada pelo parque de equipamentos (Plano Diretor, seção 03).
// "palavras" reconhecem o equipamento/produto no nome dos itens comprados e no parque cadastrado.
const DEFAULT_CROSS_SELL_RULES = [
  { base: 'Elevador', palavras: ['elevador'], ofertas: [
    { nome: 'Macaco de transmissão', palavras: ['macaco de transmiss', 'macaco transmiss'] },
    { nome: 'Cavaletes', palavras: ['cavalete'] },
  ] },
  { base: 'Scanner', palavras: ['scanner', 'thinkcar', 'eaata', 'thinktool'], ofertas: [
    { nome: 'Osciloscópio', palavras: ['osciloscop'] },
    { nome: 'Multímetro', palavras: ['multimetro'] },
  ] },
  { base: 'Máquina de ATF', palavras: ['atf', 'troca de oleo de cambio', 'fluido de cambio'], ofertas: [
    { nome: 'Adaptadores de ATF', palavras: ['adaptador'] },
  ] },
  { base: 'Alinhador', palavras: ['alinhador', 'alinhamento'], ofertas: [
    { nome: 'Balanceadora', palavras: ['balanceadora'] },
    { nome: 'Desmontadora', palavras: ['desmontadora'] },
  ] },
  { base: 'Recuperadora de gás', palavras: ['recuperadora', 'recicladora', 'recolhedora de gas'], ofertas: [
    { nome: 'Ferramentas de climatização', palavras: ['climatiz', 'manifold', 'bomba de vacuo', 'detector de vazamento'] },
  ] },
];

const DEFAULTS = {
  reconecta_cap_nathalia: 5,
  reconecta_cap_gestora: 5,
  reconecta_gestora_email: '', // vazio = gestora comercial padrão
  reconecta_gestora_name: '',
  cross_sell_rules: DEFAULT_CROSS_SELL_RULES,
  notify_due_today: true,
  notify_overdue: true,
  notify_transfer: true,
  // Sugestões automáticas de venda cruzada (IA): de vez em quando a IA propõe regras; o gestor aceita ou recusa
  cross_sell_ai_auto: true,
  cross_sell_ai_interval_days: 7,
  cross_sell_suggestions: [],
  cross_sell_rejected: [],
  cross_sell_ai_last_run: '',
};

// Mantidas pelo próprio CRM (aceitar/recusar sugestões); o PUT do painel não as altera
const INTERNAL_KEYS = new Set(['cross_sell_suggestions', 'cross_sell_rejected', 'cross_sell_ai_last_run']);

let cache = null;
let cacheTs = 0;

async function getSettings() {
  if (cache && Date.now() - cacheTs < 30000) return cache;
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  if (crmPool) {
    const r = await crmPool.query('SELECT key, value FROM crm_settings').catch(() => ({ rows: [] }));
    for (const row of r.rows) if (row.key in DEFAULTS) out[row.key] = row.value;
  }
  cache = out;
  cacheTs = Date.now();
  return out;
}

const clampInt = (v, min, max) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) throw new Error('Informe um número inteiro.');
  return Math.min(max, Math.max(min, n));
};

function cleanWords(list) {
  return (Array.isArray(list) ? list : String(list || '').split(','))
    .map((w) => String(w).trim().toLowerCase()).filter(Boolean).slice(0, 20);
}

function validate(key, value) {
  switch (key) {
    case 'reconecta_cap_nathalia':
    case 'reconecta_cap_gestora':
      return clampInt(value, 0, 50);
    case 'reconecta_gestora_email':
      return String(value || '').trim().toLowerCase().slice(0, 160);
    case 'reconecta_gestora_name':
      return String(value || '').trim().slice(0, 120);
    case 'notify_due_today':
    case 'notify_overdue':
    case 'notify_transfer':
    case 'cross_sell_ai_auto':
      return Boolean(value);
    case 'cross_sell_ai_interval_days':
      return clampInt(value, 1, 90);
    case 'cross_sell_rules': {
      if (!Array.isArray(value)) throw new Error('Regras de venda cruzada inválidas.');
      return value.slice(0, 40).map((r) => ({
        base: String(r.base || '').trim().slice(0, 80),
        palavras: cleanWords(r.palavras),
        ofertas: (Array.isArray(r.ofertas) ? r.ofertas : []).slice(0, 12).map((o) => ({
          nome: String(o.nome || '').trim().slice(0, 80),
          palavras: cleanWords(o.palavras),
        })).filter((o) => o.nome),
      })).filter((r) => r.base && r.palavras.length && r.ofertas.length);
    }
    default:
      throw new Error(`Configuração desconhecida: ${key}`);
  }
}

async function updateSettings(patch = {}, actor = 'Equipe CRM') {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  const changed = {};
  for (const [key, raw] of Object.entries(patch || {})) {
    if (!(key in DEFAULTS) || INTERNAL_KEYS.has(key)) continue;
    const value = validate(key, raw);
    await crmPool.query(
      `INSERT INTO crm_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [key, JSON.stringify(value), actor]
    );
    changed[key] = value;
  }
  cache = null;
  if (Object.keys(changed).length) {
    recordAuditLog({ actor: { name: actor }, action: 'settings_updated', targetId: 'crm_settings', targetName: 'Configurações do CRM', details: changed });
  }
  return getSettings();
}

async function resetSetting(key, actor = 'Equipe CRM') {
  if (!crmPool || !(key in DEFAULTS)) return getSettings();
  await crmPool.query('DELETE FROM crm_settings WHERE key = $1', [key]);
  cache = null;
  recordAuditLog({ actor: { name: actor }, action: 'settings_reset', targetId: 'crm_settings', targetName: key, details: {} });
  return getSettings();
}

async function writeInternal(key, value, actor = 'Sistema CRM') {
  if (!crmPool || !INTERNAL_KEYS.has(key)) throw new Error(`Configuração interna desconhecida: ${key}`);
  await crmPool.query(
    `INSERT INTO crm_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [key, JSON.stringify(value), actor]
  );
  cache = null;
}

module.exports = { writeInternal, getSettings, updateSettings, resetSetting, DEFAULTS, _clearCache: () => { cache = null; } };
