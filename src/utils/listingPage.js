import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Paginação com URL própria (?pagina=N) para categorias e marcas: cada página tem endereço,
 * canonical e links <a href> que os buscadores seguem. A página 1 fica sem o parâmetro.
 */
export const PAGE_PARAM = 'pagina';

export function readPageParam(search) {
  const raw = typeof search === 'string' ? search : (typeof window !== 'undefined' ? window.location.search : '');
  const n = parseInt(new URLSearchParams(raw).get(PAGE_PARAM), 10);
  return Number.isFinite(n) && n > 1 ? n : 1;
}

export function pageHref(basePath, page) {
  return page > 1 ? `${basePath}?${PAGE_PARAM}=${page}` : basePath;
}

/** Semente fixa por categoria/marca: a ordem "destaque" fica igual a cada visita (página 2 mostra sempre os mesmos itens). */
export function seedFromString(value) {
  const str = String(value || 'athena');
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 1000000;
}

function writePageToUrl(page, push) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (page > 1) params.set(PAGE_PARAM, String(page));
  else params.delete(PAGE_PARAM);
  const qs = params.toString();
  const url = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
  if (url === `${window.location.pathname}${window.location.search}`) return;
  window.history[push ? 'pushState' : 'replaceState']({}, '', url);
}

/**
 * Estado da página atual ligado à URL.
 * - setPage(n, { push: true }) ao clicar na paginação (o "voltar" do navegador volta de página);
 * - trocar de categoria/marca (idKey) relê o ?pagina= da URL nova;
 * - mudanças em resetDeps (busca, ordem, itens por página) voltam para a página 1. Na montagem nada
 *   é resetado, para respeitar o ?pagina= de quem chegou por link.
 */
export function useListingPage(idKey, resetDeps = []) {
  const [page, setPageState] = useState(() => readPageParam());

  useEffect(() => {
    const onPop = () => setPageState(readPageParam());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const setPage = useCallback((n, { push = false } = {}) => {
    const next = Math.max(1, Number(n) || 1);
    setPageState(next);
    writePageToUrl(next, push);
  }, []);

  const idMounted = useRef(false);
  useEffect(() => {
    if (!idMounted.current) { idMounted.current = true; return; }
    setPageState(readPageParam());
  }, [idKey]);

  const depsMounted = useRef(false);
  useEffect(() => {
    if (!depsMounted.current) { depsMounted.current = true; return; }
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, resetDeps);

  return [page, setPage];
}
