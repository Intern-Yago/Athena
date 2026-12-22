/** Clique comum (botão esquerdo, sem Ctrl/Cmd/Shift/Alt): a SPA navega sozinha; os outros ficam com o navegador. */
export function isPlainLeftClick(e) {
  return !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
}

export function routeHref(to) {
  return `/${String(to || '').replace(/^\/+/, '')}`;
}

/** Navega dentro da SPA sem precisar de onNavigate (o App escuta "athena:navigate" e chama navigateTo). */
export const SPA_NAVIGATE_EVENT = 'athena:navigate';
export function spaNavigate(to) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SPA_NAVIGATE_EVENT, { detail: String(to || '').replace(/^\/+/, '') }));
}
