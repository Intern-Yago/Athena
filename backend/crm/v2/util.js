'use strict';
const crypto = require('crypto');

const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '');

function isValidCpf(d) {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(d[n])) return false;
  }
  return true;
}

function isValidCnpj(d) {
  if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (base, weights) => {
    const s = base.split('').reduce((acc, x, i) => acc + Number(x) * weights[i], 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, ...w1];
  return calc(d.slice(0, 12), w1) === Number(d[12]) && calc(d.slice(0, 13), w2) === Number(d[13]);
}

/** Normaliza CPF/CNPJ: { norm, valid, kind } */
function normalizeDocument(v) {
  const norm = onlyDigits(v);
  if (!norm) return { norm: null, valid: false, kind: null };
  if (norm.length === 11) return { norm, valid: isValidCpf(norm), kind: 'cpf' };
  if (norm.length === 14) return { norm, valid: isValidCnpj(norm), kind: 'cnpj' };
  return { norm, valid: false, kind: null };
}

function normalizePhone(v) {
  let d = onlyDigits(v);
  if (!d) return null;
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  return d.slice(-11);
}

const normalizeName = (v) => String(v ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function generateId(prefix) {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

const sha = (s, len = 32) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, len);

/** Formata data (Date | 'YYYY-MM-DD') como 'YYYY-MM-DD' no fuso de Brasília. */
function isoDate(d) {
  if (typeof d === 'string') return d.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
}

/**
 * Data de coluna DATE como 'YYYY-MM-DD'. O driver pode entregar meia-noite local ou meia-noite UTC;
 * nos dois casos o dia civil é preservado (sem deslocar para o dia anterior por fuso).
 */
function dateText(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string') return v.slice(0, 10);
  if (v instanceof Date) {
    if (v.getUTCHours() === 0 && v.getUTCMinutes() === 0) return v.toISOString().slice(0, 10);
    return isoDate(v);
  }
  return String(v).slice(0, 10);
}

function addDays(dateStr, days) {
  const d = new Date(`${isoDate(dateStr)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Substitui {{variaveis}} do modelo. Variáveis ausentes ficam visíveis como [variavel] para revisão. */
function renderTemplate(body, vars = {}) {
  return String(body).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => {
    const v = vars[k];
    return v === undefined || v === null || v === '' ? `[${k}]` : String(v);
  });
}

module.exports = {
  onlyDigits, isValidCpf, isValidCnpj, normalizeDocument, normalizePhone, normalizeName,
  generateId, sha, isoDate, dateText, addDays, renderTemplate,
};
