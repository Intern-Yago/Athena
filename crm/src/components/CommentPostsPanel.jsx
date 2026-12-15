import React, { useCallback, useEffect, useState } from 'react';
import { Instagram, Loader2, RefreshCw, ExternalLink, MessageCircle, AlertTriangle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

/**
 * Onde o Respondedor de comentários (IA) responde: lista os últimos posts do Instagram
 * com uma chave liga/desliga por post. Post de sorteio começa desligado.
 */
export default function CommentPostsPanel({ agentId = 'ig_commenter' }) {
  const { API_BASE_URL, getAuthHeaders, user } = useAuth();
  const { isDark } = useTheme();
  const canEdit = ['admin', 'gestor'].includes(String(user?.role || '').toLowerCase());
  const [posts, setPosts] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');

  const load = useCallback(async () => {
    setError('');
    setPosts(null);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/agents/${agentId}/posts?limit=12`, { headers: getAuthHeaders() });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || `Erro ${res.status}`);
      setPosts(j.data || []);
    } catch (e) {
      setError(e.message);
      setPosts([]);
    }
  }, [API_BASE_URL, getAuthHeaders, agentId]);

  useEffect(() => { load(); }, [load]);

  const toggle = async (post) => {
    setSaving(post.id);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/crm/agents/${agentId}/posts/${post.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ enabled: !post.enabled }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || `Erro ${res.status}`);
      setPosts((list) => list.map((p) => (p.id === post.id
        ? { ...p, enabled: !post.enabled, reason: !post.enabled ? 'ligado no painel' : 'desligado no painel' }
        : p)));
    } catch (e) {
      setError(e.message);
    }
    setSaving('');
  };

  const card = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <section className={`rounded-2xl border p-5 mb-4 ${card}`} aria-labelledby="ig-posts-title">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 id="ig-posts-title" className="text-sm font-black flex items-center gap-2">
            <Instagram className="w-4 h-4 text-pink-500" aria-hidden="true" /> Onde a IA responde comentários
          </h2>
          <p className={`text-xs ${muted}`}>
            Últimos posts do Instagram. Desligue os posts em que a IA não deve responder. Post com "sorteio" na legenda já começa desligado.
          </p>
        </div>
        <button type="button" onClick={load} className={`shrink-0 p-2 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'}`} aria-label="Atualizar lista de posts">
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {error && (
        <p className="mb-3 p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </p>
      )}

      {posts === null ? (
        <p className={`text-xs flex items-center gap-2 ${muted}`}><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando posts...</p>
      ) : posts.length === 0 ? (
        <p className={`text-xs ${muted}`}>Nenhum post encontrado.</p>
      ) : (
        <ul className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
          {posts.map((p) => (
            <li key={p.id} className="py-2.5 flex items-center gap-3">
              {p.thumbnail ? (
                <img src={p.thumbnail} alt="" className="w-11 h-11 rounded-lg object-cover shrink-0" loading="lazy" />
              ) : (
                <div className={`w-11 h-11 rounded-lg shrink-0 ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`} />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold truncate">{p.caption || '(sem legenda)'}</p>
                <p className={`text-[11px] flex items-center gap-2 ${muted}`}>
                  <span>{p.timestamp ? new Date(p.timestamp).toLocaleDateString('pt-BR') : ''}</span>
                  <span className="flex items-center gap-1"><MessageCircle className="w-3 h-3" aria-hidden="true" /> {p.comments_count}</span>
                  {p.permalink && (
                    <a href={p.permalink} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-amber-500">
                      ver post <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                  {!p.enabled && <span className="text-amber-500">· {p.reason}</span>}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={p.enabled}
                aria-label={`IA responde comentários deste post: ${p.enabled ? 'ligado' : 'desligado'}`}
                disabled={!canEdit || saving === p.id}
                onClick={() => toggle(p)}
                className={`shrink-0 relative w-11 h-6 rounded-full transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${p.enabled ? 'bg-emerald-500' : isDark ? 'bg-slate-700' : 'bg-slate-300'}`}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${p.enabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
