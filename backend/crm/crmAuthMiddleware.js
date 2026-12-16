/**
 * crmAuthMiddleware.js
 * 
 * Middleware de segurança e autenticação para o módulo Athena CRM.
 * Garante que:
 * 1. O token JWT seja válido, assinado com HMAC-SHA256 e não-expirado.
 * 2. O usuário possua papel de equipe comercial ou administrativa (admin, staff, vendedor, etc.).
 * 3. Clientes comuns do e-commerce não consigam acessar os dados confidenciais do CRM.
 */

const crypto = require('crypto');
const { crmPool } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || (
  console.warn('[SECURITY WARN] JWT_SECRET não configurado no CRM. Utilizando segredo randômico efêmero.'),
  crypto.randomBytes(32).toString('hex')
);

const ALLOWED_CRM_ROLES = new Set([
  'admin',
  'staff',
  'vendedor',
  'comercial',
  'administrativo',
  'financeiro',
  'tecnico',
  'operacoes',
  'edicao',
  'editor'
]);

// Permissões que o admin pode ajustar (padrão do cargo e exceção individual)
const CONFIGURABLE_PERMISSION_KEYS = [
  'canManageContracts', 'canManagePlans', 'canAccessFinancial', 'canManageFinancial', 'canAccessTechnical',
  'canScheduleVisits', 'canAccessAI', 'canCreateVouchers',
  'canViewAgenda', 'canViewFunnels', 'canViewProducts', 'canViewEquipment', 'canViewRadar', 'canViewTeamTasks',
];

function getSubscriptionPermissions(role, overrides = {}, roleDefaults = null) {
  const r = String(role || '').toLowerCase();
  const isAdmin = r === 'admin' || r === 'staff' || r === 'operacoes';
  const isAdminFin = r === 'administrativo' || r === 'financeiro';
  const isTech = r === 'tecnico';
  const isCommercial = r === 'vendedor' || r === 'comercial';

  const base = {
    role: r,
    canManageContracts: isAdmin || isAdminFin || isCommercial,
    canManagePlans: isAdmin || isAdminFin || isCommercial,
    canAccessFinancial: isAdmin || isAdminFin || isCommercial,
    canManageFinancial: isAdmin || isAdminFin,
    canAccessTechnical: isAdmin || isTech,
    canScheduleVisits: isAdmin || isTech || isCommercial,
    canAccessAI: r === 'admin',
    // Telas do menu (ver). Agenda: ver é separado de agendar visitas.
    canViewAgenda: true,
    canViewFunnels: !isTech,
    canViewProducts: !isTech,
    canViewEquipment: !isTech,
    canViewRadar: !isTech,
    canViewTeamTasks: r === 'admin' || r === 'gestor',
    // CRM 2.0 (Plano Diretor): central de tarefas, ficha de compras, Reconecta e indicadores.
    canUseCrm2: isAdmin || isAdminFin || isCommercial,
    canManageCrm2Config: r === 'admin',
    canImportCrm2: r === 'admin',
    // Vouchers com QR: gerar e cancelar. Dar baixa é liberado para toda a equipe logada.
    canCreateVouchers: isAdmin || isCommercial || r === 'gestor',
  };

  if (roleDefaults && typeof roleDefaults === 'object') {
    for (const key of Object.keys(base)) {
      if (key === 'role') continue;
      if (typeof roleDefaults[key] === 'boolean') {
        base[key] = roleDefaults[key];
      }
    }
  }

  if (overrides && typeof overrides === 'object') {
    for (const key of Object.keys(base)) {
      if (key === 'role') continue;
      if (typeof overrides[key] === 'boolean') {
        base[key] = overrides[key];
      }
    }
  }
  // Com o CRM 2.0 desligado no servidor, ninguém vê o menu nem as telas do 2.0 (evita tela de erro).
  if (process.env.CRM2_ENABLED !== '1') {
    base.canUseCrm2 = false;
    base.canManageCrm2Config = false;
    base.canImportCrm2 = false;
  }
  return { ...base, overrides: overrides || {} };
}

function verifyCrmToken(token) {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, signature] = parts;
  const data = `${encodedHeader}.${encodedPayload}`;
  const expectedSignature = crypto.createHmac('sha256', JWT_SECRET).update(data).digest('base64url');

  try {
    const sigBuffer = Buffer.from(signature);
    const expBuffer = Buffer.from(expectedSignature);
    if (sigBuffer.length !== expBuffer.length || !crypto.timingSafeEqual(sigBuffer, expBuffer)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      return null; // Token expirado
    }
    return payload;
  } catch (err) {
    return null;
  }
}

const accountCache = new Map(); // id -> { at, row }
const ACCOUNT_CACHE_MS = 30 * 1000;
async function currentAccount(id) {
  if (!crmPool || !id) return null;
  const hit = accountCache.get(id);
  if (hit && Date.now() - hit.at < ACCOUNT_CACHE_MS) return hit.row;
  try {
    const r = await crmPool.query('SELECT role, is_locked FROM users WHERE id = $1', [String(id)]);
    const row = r.rows[0] || null;
    accountCache.set(id, { at: Date.now(), row });
    if (accountCache.size > 500) accountCache.delete(accountCache.keys().next().value);
    return row;
  } catch (_) {
    return null; // sem tabela users (ambiente local): segue com o cargo do token
  }
}

async function requireCrmAuth(req, res, next) {
  // Rotas públicas (healthcheck)
  if (req.path === '/health') {
    return next();
  }

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') 
    ? authHeader.substring(7).trim() 
    : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Acesso não autorizado ao CRM. Token de autenticação não fornecido.'
    });
  }

  const user = verifyCrmToken(token);
  if (!user) {
    return res.status(401).json({
      success: false,
      error: 'Sessão do CRM inválida ou expirada. Por favor, autentique-se novamente.'
    });
  }

  // Cargo atual vem do cadastro, não do token: trocar o cargo (ex.: admin → administrativo) vale na hora,
  // sem a pessoa precisar sair e entrar de novo. Conta bloqueada perde o acesso.
  const current = await currentAccount(user.id);
  if (current && current.is_locked) {
    return res.status(403).json({ success: false, error: 'Conta bloqueada. Fale com o administrador.' });
  }
  if (current && current.role) user.role = current.role;

  const userRole = String(user.role || '').toLowerCase();
  if (!ALLOWED_CRM_ROLES.has(userRole)) {
    return res.status(403).json({
      success: false,
      error: 'Acesso negado. Apenas membros da equipe comercial ou administradores podem acessar o CRM.'
    });
  }

  let overrides = {};
  let roleDefaults = null;
  if (crmPool && user.id) {
    try {
      const [pRes, rRes] = await Promise.all([
        crmPool.query('SELECT permissions FROM crm_user_permissions WHERE user_id = $1', [user.id]),
        crmPool.query('SELECT permissions FROM crm_role_permissions WHERE role = $1', [userRole]),
      ]);
      if (pRes.rows[0]?.permissions && typeof pRes.rows[0].permissions === 'object') {
        overrides = pRes.rows[0].permissions;
      }
      if (rRes.rows[0]?.permissions && typeof rRes.rows[0].permissions === 'object') {
        roleDefaults = rRes.rows[0].permissions;
      }
    } catch (_) {}
  }

  req.crmUser = user;
  req.user = user;
  req.crmPermissions = getSubscriptionPermissions(userRole, overrides, roleDefaults);
  next();
}

// Rate Limiter em memória para proteção do endpoint de Lookup (CPF/CNPJ)
const lookupTracker = new Map();
const LOOKUP_WINDOW_MS = 60 * 1000; // 1 minuto
const MAX_LOOKUPS_PER_WINDOW = 30;  // 30 consultas por minuto por IP

function rateLimitLookup(req, res, next) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  
  const record = lookupTracker.get(ip) || { count: 0, resetAt: now + LOOKUP_WINDOW_MS };
  
  if (now > record.resetAt) {
    record.count = 1;
    record.resetAt = now + LOOKUP_WINDOW_MS;
  } else {
    record.count++;
  }
  
  lookupTracker.set(ip, record);

  if (record.count > MAX_LOOKUPS_PER_WINDOW) {
    return res.status(429).json({
      success: false,
      error: 'Limite de consultas excedido. Aguarde 1 minuto antes de consultar novos documentos.'
    });
  }

  // Limpeza periódica de memória
  if (lookupTracker.size > 2000) {
    for (const [k, v] of lookupTracker.entries()) {
      if (now > v.resetAt) lookupTracker.delete(k);
    }
  }

  next();
}

function requireSubscriptionRole(allowedRoles) {
  const allowedSet = new Set(allowedRoles.map((r) => String(r).toLowerCase()));
  return (req, res, next) => {
    const role = String(req.crmUser?.role || '').toLowerCase();
    if (role === 'admin' || allowedSet.has(role)) return next();
    return res.status(403).json({
      success: false,
      error: `Permissão insuficiente (${role || 'sem perfil'}) para esta operação.`
    });
  };
}

function requirePermission(flagName) {
  return (req, res, next) => {
    const perms = req.crmPermissions || getSubscriptionPermissions(req.crmUser?.role);
    if (perms[flagName] === true) return next();
    return res.status(403).json({
      success: false,
      error: `Acesso negado: você não possui permissão (${flagName}) para esta operação.`
    });
  };
}

module.exports = {
  requireCrmAuth,
  requireSubscriptionRole,
  requirePermission,
  getSubscriptionPermissions,
  CONFIGURABLE_PERMISSION_KEYS,
  rateLimitLookup,
  verifyCrmToken
};
