// Quais telas do menu a pessoa vê. Vem de /crm/my-permissions (padrão do cargo + exceção individual);
// se a permissão ainda não chegou do servidor, usa a regra antiga pelo cargo.
export function screenAccess(user, perms = {}) {
  const r = String(user?.role || '').toLowerCase();
  const isAdmin = r === 'admin';
  const isTech = r === 'tecnico';
  const isAdminFin = r === 'administrativo' || r === 'financeiro';
  const pick = (key, fallback) => (typeof perms?.[key] === 'boolean' ? perms[key] : fallback);
  return {
    agenda: pick('canViewAgenda', true),
    scheduleVisits: pick('canScheduleVisits', !isAdminFin),
    funnels: pick('canViewFunnels', !isTech),
    products: pick('canViewProducts', !isTech),
    equipment: pick('canViewEquipment', !isTech),
    radar: pick('canViewRadar', !isTech),
    teamTasks: pick('canViewTeamTasks', isAdmin || r === 'gestor'),
    ai: pick('canAccessAI', isAdmin),
    team: isAdmin,
    subscriptions: Boolean(
      pick('canAccessFinancial', !isTech) || pick('canAccessTechnical', !isAdminFin) || pick('canManageContracts', !isTech)
    ),
  };
}
