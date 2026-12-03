import React, { useState, useEffect } from 'react';
import { Search, Plus, Trash2, X, Save, Sparkles, Edit3, Check } from 'lucide-react';
import { setSearchSynonyms, getSearchSynonyms } from '../../utils/productSearch';

/**
 * Aba estilo Shopify Search & Discovery para gerenciar grupos de sinônimos de busca no catálogo.
 */
export default function SearchSynonymsTab({ API_BASE_URL, getAuthHeaders, showNotification }) {
  const [groups, setGroups] = useState(() => getSearchSynonyms());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [newTermsInput, setNewTermsInput] = useState('');
  const [newTermsList, setNewTermsList] = useState([]);

  const [editingId, setEditingId] = useState(null);
  const [editingTerms, setEditingTerms] = useState([]);
  const [editingTermInput, setEditingTermInput] = useState('');

  useEffect(() => {
    let active = true;
    const loadSynonyms = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/search-synonyms`);
        if (res.ok) {
          const data = await res.json();
          if (active && Array.isArray(data)) {
            setGroups(data);
            setSearchSynonyms(data);
          }
        }
      } catch (err) {
        console.warn('Falha ao carregar sinônimos:', err);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadSynonyms();
    return () => { active = false; };
  }, [API_BASE_URL]);

  const persistGroups = async (nextGroups, successMsg = 'Sinônimos salvos e ativados na busca!') => {
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/search-synonyms`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ synonyms: nextGroups })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao salvar sinônimos');
      }
      const saved = Array.isArray(data.synonyms) ? data.synonyms : nextGroups;
      setGroups(saved);
      setSearchSynonyms(saved);
      if (showNotification) showNotification(successMsg, 'success');
    } catch (err) {
      if (showNotification) showNotification(err.message || 'Erro ao salvar sinônimos', 'error');
    } finally {
      setSaving(false);
    }
  };

  const parseTokensFromInput = (raw) => {
    return String(raw || '')
      .split(/[,;\n]+/)
      .map(t => t.trim().toLowerCase())
      .filter(Boolean);
  };

  const handleAddNewTermChip = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const parsed = parseTokensFromInput(newTermsInput);
      if (parsed.length > 0) {
        setNewTermsList(prev => Array.from(new Set([...prev, ...parsed])));
        setNewTermsInput('');
      }
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    const pending = parseTokensFromInput(newTermsInput);
    const merged = Array.from(new Set([...newTermsList, ...pending]));
    if (merged.length < 2) {
      if (showNotification) showNotification('Informe pelo menos 2 termos para criar um grupo de sinônimos (ex: banco, banqueta).', 'error');
      return;
    }
    const nextGroups = [
      ...groups,
      { id: `syn_${Date.now()}`, terms: merged }
    ];
    setNewTermsList([]);
    setNewTermsInput('');
    await persistGroups(nextGroups, `Grupo de sinônimos "${merged.join(' ↔ ')}" adicionado!`);
  };

  const handleDeleteGroup = async (id) => {
    const nextGroups = groups.filter(g => g.id !== id);
    await persistGroups(nextGroups, 'Grupo de sinônimos removido.');
  };

  const startEdit = (group) => {
    setEditingId(group.id);
    setEditingTerms([...(group.terms || [])]);
    setEditingTermInput('');
  };

  const handleAddEditTerm = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const parsed = parseTokensFromInput(editingTermInput);
      if (parsed.length > 0) {
        setEditingTerms(prev => Array.from(new Set([...prev, ...parsed])));
        setEditingTermInput('');
      }
    }
  };

  const handleSaveEdit = async (id) => {
    const pending = parseTokensFromInput(editingTermInput);
    const merged = Array.from(new Set([...editingTerms, ...pending]));
    if (merged.length < 2) {
      if (showNotification) showNotification('Um grupo precisa ter pelo menos 2 termos.', 'error');
      return;
    }
    const nextGroups = groups.map(g => (g.id === id ? { ...g, terms: merged } : g));
    setEditingId(null);
    setEditingTerms([]);
    setEditingTermInput('');
    await persistGroups(nextGroups, 'Grupo de sinônimos atualizado!');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header explicativo estilo Shopify Search & Discovery */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-amber-100 text-amber-700">
                <Search className="w-5 h-5" />
              </span>
              <h2 className="text-lg font-black text-slate-900">Sinônimos de Busca no Catálogo</h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
              Conecte termos equivalentes que os clientes digitam na barra de pesquisa (ex.: <strong>banco ↔ banqueta</strong>, <strong>rampa ↔ alinhador</strong>). Quando alguém pesquisar qualquer termo de um grupo, o site passa a exibir produtos com os demais termos também.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl shrink-0">
            <Sparkles className="w-4 h-4" />
            <span>{groups.length} {groups.length === 1 ? 'grupo ativo' : 'grupos ativos'}</span>
          </div>
        </div>
      </div>

      {/* Formulário para Novo Grupo */}
      <form onSubmit={handleCreateGroup} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
          <Plus className="w-4 h-4 text-amber-600" />
          Criar Novo Grupo de Sinônimos
        </h3>

        <div className="space-y-2">
          <label className="block text-xs font-bold text-slate-600">
            Termos equivalentes (separe por vírgula ou pressione Enter após cada palavra)
          </label>
          <div className="flex flex-wrap items-center gap-2 p-2.5 bg-slate-50 border border-slate-300 rounded-xl focus-within:border-amber-500 focus-within:bg-white transition-colors">
            {newTermsList.map((term) => (
              <span
                key={term}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold border border-amber-300"
              >
                {term}
                <button
                  type="button"
                  onClick={() => setNewTermsList(prev => prev.filter(t => t !== term))}
                  className="text-amber-700 hover:text-amber-950 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
            <input
              type="text"
              value={newTermsInput}
              onChange={(e) => setNewTermsInput(e.target.value)}
              onKeyDown={handleAddNewTermChip}
              placeholder={newTermsList.length === 0 ? 'Ex: banco, banqueta, mocho' : 'Adicionar outro termo...'}
              className="flex-1 min-w-[180px] bg-transparent text-xs sm:text-sm text-slate-900 placeholder-slate-400 outline-none py-1"
            />
          </div>
        </div>

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Salvando...' : 'Adicionar Grupo de Sinônimos'}</span>
          </button>
        </div>
      </form>

      {/* Lista de Grupos Cadastrados */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-black uppercase tracking-wider text-slate-600">
            Grupos Configurados
          </span>
          {loading && <span className="text-xs text-slate-400">Carregando...</span>}
        </div>

        {groups.length === 0 && !loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum grupo de sinônimos cadastrado ainda.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {groups.map((group) => {
              const isEditing = editingId === group.id;
              return (
                <div key={group.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                  {isEditing ? (
                    <div className="flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2 p-2 bg-white border border-amber-400 rounded-xl">
                        {editingTerms.map((term) => (
                          <span
                            key={term}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold border border-amber-300"
                          >
                            {term}
                            <button
                              type="button"
                              onClick={() => setEditingTerms(prev => prev.filter(t => t !== term))}
                              className="text-amber-700 hover:text-amber-950 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                        <input
                          type="text"
                          value={editingTermInput}
                          onChange={(e) => setEditingTermInput(e.target.value)}
                          onKeyDown={handleAddEditTerm}
                          placeholder="Novo termo + Enter..."
                          className="flex-1 min-w-[140px] text-xs outline-none py-1"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(group.id)}
                          disabled={saving}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        {(group.terms || []).map((term, i) => (
                          <React.Fragment key={term}>
                            <span className="px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold">
                              {term}
                            </span>
                            {i < group.terms.length - 1 && (
                              <span className="text-amber-600 font-black text-xs">↔</span>
                            )}
                          </React.Fragment>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(group)}
                          className="p-2 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                          title="Editar grupo"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGroup(group.id)}
                          disabled={saving}
                          className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Excluir grupo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
