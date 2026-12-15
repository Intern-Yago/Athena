import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Instagram, Loader2, ExternalLink, MessageCircle, AlertTriangle, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

/**
 * Configurações do Respondedor de comentários: em quais posts do Instagram a IA responde.
 * Janela aberta pela engrenagem "Posts" do card do agente; lista com rolagem infinita.
 * Post com "sorteio" na legenda começa desligado.
 */
export default function CommentPostsPanel({ agentId = 'ig_commenter', isOpen, onClose }) {
  const { API_BASE_URL, getAuthHeaders, user } = useAuth();
  const { isDark } = useTheme();
  const canEdit = ['admin', 'gestor'].includes(String(user?.role || '').toLowerCase());
  const [posts, setPosts] = useState([]);
  const [next, setNext] = useState(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const sentinel = useRef(null);
  const scroller = useRef(null);
  const busy = useRef(false);

  const loadPage = useCallback(async (cursor) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ limit: '12', ...(cursor ? { after: cursor } : {}) });
      const res = await fetch(`${API_BASE_URL}/crm/agents/${agentId}/posts?${qs}`, { headers: getAuthHeaders() });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || `Erro ${res.status}`);
      const page = j.data?.posts || [];
      setPosts((list) => {
        const seen = new Set(list.map((p) => p.id));
        return [...list, ...page.filter((p) => !seen.has(p.id))];
      });
      setNext(j.data?.next || null);
      setDone(!j.data?.next);
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
    busy.current = false;
  }, [API_BASE_URL, getAuthHeaders, agentId]);

  // Abre do zero a cada vez
  useEffect(() => {
    if (!isOpen) return;
    setPosts([]); setNext(null); setDone(false); setError('');
    loadPage(null);
  }, [isOpen, loadPage]);

  // Rolagem infinita: carrega a próxima página quando o fim da lista aparece
  useEffect(() => {
    if (!isOpen || !sentinel.current) return undefined;
    const obs = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && next && !done && !error) loadPage(next);
    }, { root: scroller.current, rootMargin: '200px' });
    obs.observe(sentinel.current);
    return () => obs.disconnect();
  }, [isOpen, next, done, error, loadPage]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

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

  if (!isOpen) return null;

  const card = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const offCount = posts.filter((p) => !p.enabled).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="ig-posts-title" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`w-full max-w-2xl rounded-2xl border shadow-2xl flex flex-col max-h-[calc(100vh-3rem)] ${card}`}>
        <div className={`flex items-start justify-between gap-3 p-5 pb-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <div>
            <h2 id="ig-posts-title" className="text-sm font-black flex items-center gap-2">
              <Instagram className="w-4 h-4 text-pink-500" aria-hidden="true" /> Respondedor de comentários: posts
            </h2>
            <p className={`text-xs ${muted}`}>
              Desligue os posts em que a IA não deve responder. Post com "sorteio" na legenda já começa desligado.
              {offCount > 0 && <span className="text-amber-500"> {offCount} desligado{offCount > 1 ? 's' : ''} nesta lista.</span>}
            </p>
          </div>
          <button type="button" onClick={onClose} className={`shrink-0 p-2 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'}`} aria-label="Fechar">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={scroller} className="overflow-y-auto px-5 py-2">
          {error && (
            <p className="my-2 p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center justify-between gap-2" role="alert">
              <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</span>
              <button type="button" onClick={() => loadPage(next)} className="font-bold underline cursor-pointer">Tentar de novo</button>
            </p>
          )}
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
                  <p className={`text-[11px] flex items-center gap-2 flex-wrap ${muted}`}>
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
          <div ref={sentinel} className="h-1" />
          {loading && <p className={`py-3 text-xs flex items-center gap-2 ${muted}`}><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando posts...</p>}
          {!loading && done && posts.length > 0 && <p className={`py-3 text-[11px] text-center ${muted}`}>Fim da lista.</p>}
          {!loading && done && posts.length === 0 && !error && <p className={`py-3 text-xs ${muted}`}>Nenhum post encontrado.</p>}
        </div>
      </div>
    </div>
  );
}
