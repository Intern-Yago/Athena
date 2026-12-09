import React from 'react';
import { ListChecks, Users, RefreshCcw, BarChart3, Settings2, FileWarning } from 'lucide-react';
import { useUi } from './shared';
import TaskCenter from './TaskCenter';
import CustomerBase from './CustomerBase';
import ReconectaView from './ReconectaView';
import IndicatorsView from './IndicatorsView';
import ConfigView from './ConfigView';
import ImportReview from './ImportReview';

const TABS = [
  { id: 'tarefas', label: 'Central de Tarefas', icon: ListChecks },
  { id: 'clientes', label: 'Base ABC/RFV', icon: Users },
  { id: 'reconecta', label: 'Reconecta', icon: RefreshCcw },
  { id: 'indicadores', label: 'Indicadores', icon: BarChart3 },
  { id: 'config', label: 'Régua & Modelos', icon: Settings2, perm: 'canManageCrm2Config' },
  { id: 'importacao', label: 'Revisão da Importação', icon: FileWarning, perm: 'canImportCrm2' },
];

export default function Crm2Hub({ currentPath, onNavigate, crmPermissions = {} }) {
  const ui = useUi();
  const tab = (currentPath.split('?')[0].split('/')[2]) || 'tarefas';
  const tabs = TABS.filter((t) => !t.perm || crmPermissions[t.perm]);
  const isAdmin = Boolean(crmPermissions.canManageCrm2Config);

  if (crmPermissions && crmPermissions.canUseCrm2 === false) {
    return <div className="p-8 text-center text-sm text-red-400 font-bold">Seu perfil não tem acesso ao CRM 2.0.</div>;
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className={`px-4 pt-3 pb-2 flex gap-1.5 overflow-x-auto ${ui.isDark ? 'border-b border-slate-800' : 'border-b border-slate-200'}`}>
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = t.id === tab;
          return (
            <button key={t.id} type="button" onClick={() => onNavigate(`/crm2/${t.id}`)}
              className={`shrink-0 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                active ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20' : ui.isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'}`}>
              <Icon className="w-3.5 h-3.5" />{t.label}
            </button>
          );
        })}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {tab === 'tarefas' && <TaskCenter />}
        {tab === 'clientes' && <CustomerBase />}
        {tab === 'reconecta' && <ReconectaView isAdmin={isAdmin} onNavigate={onNavigate} />}
        {tab === 'indicadores' && <IndicatorsView />}
        {tab === 'config' && isAdmin && <ConfigView />}
        {tab === 'importacao' && crmPermissions.canImportCrm2 && <ImportReview />}
      </div>
    </div>
  );
}
