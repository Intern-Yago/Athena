/**
 * Fechar modal clicando fora (no fundo escuro) ou com a tecla Esc — para todos os modais do CRM.
 *
 * Os modais são um fundo fixo que cobre a tela com o painel dentro. Em vez de repetir a lógica
 * em cada um, isto escuta a página inteira: se o clique começou e terminou no próprio fundo
 * (fora do painel), aciona o botão de fechar daquele modal (o X, "Fechar" ou "Cancelar"),
 * do mesmo jeito que a pessoa faria. Assim cada modal fecha pelo seu próprio caminho.
 *
 * Para um modal que não pode fechar assim (ex.: troca de senha obrigatória), marque o fundo
 * com o atributo data-no-backdrop-close.
 */

// Rótulos aceitos como "fechar o modal". Nada de "Fechar venda", "Fechar pedido" etc.
const CLOSE_LABEL = /^(fechar|close|cancelar|voltar)( (modal|janela|painel|menu|detalhes|busca))?$/i;

function visible(b) {
  return !b.disabled && b.offsetParent !== null;
}

function coversViewport(el) {
  const r = el.getBoundingClientRect();
  return r.width >= window.innerWidth * 0.95 && r.height >= window.innerHeight * 0.95;
}

function isLayer(el) {
  if (!(el instanceof HTMLElement)) return false;
  const pos = getComputedStyle(el).position;
  return (pos === 'fixed' || pos === 'absolute') && coversViewport(el);
}

/** Fundo do modal que contém o elemento (o fundo fixo que cobre a tela). */
function overlayOf(el) {
  let cur = el;
  while (cur && cur !== document.body) {
    if (cur instanceof HTMLElement && getComputedStyle(cur).position === 'fixed' && coversViewport(cur)) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function findCloseButton(overlay) {
  const buttons = [...overlay.querySelectorAll('button, [role="button"]')].filter(visible);
  const label = (b) => (b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
  // O X do topo: botão só com o ícone X, perto do topo do painel (um X no meio do formulário
  // costuma ser "remover item", não fechar).
  const panel = overlay.firstElementChild || overlay;
  const panelTop = panel.getBoundingClientRect().top;
  const isTopX = (b) => !b.textContent.trim()
    && b.querySelector('svg.lucide-x, svg.lucide-x-circle')
    && b.getBoundingClientRect().top - panelTop < 120;
  return (
    overlay.querySelector('[data-modal-close]')
    || buttons.find((b) => CLOSE_LABEL.test(label(b)))
    || buttons.find(isTopX)
    || buttons.find((b) => CLOSE_LABEL.test(b.textContent.trim()))
    || null
  );
}

/** O modal mais à frente (último no DOM entre os fundos visíveis). */
function topmostOverlay() {
  const all = [...document.querySelectorAll('.fixed.inset-0')].filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed');
  for (let i = all.length - 1; i >= 0; i -= 1) {
    const el = all[i];
    if (coversViewport(el) && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none') return el;
  }
  return null;
}

function tryClose(overlay) {
  if (!overlay || overlay.closest('[data-no-backdrop-close]')) return false;
  const btn = findCloseButton(overlay);
  if (!btn) return false;
  btn.click();
  return true;
}

let installed = false;

export function installBackdropDismiss() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  let downTarget = null;

  // Só fecha se o clique começou e terminou no fundo (não fecha ao arrastar uma seleção de texto para fora).
  document.addEventListener('mousedown', (e) => { downTarget = e.target; }, true);
  document.addEventListener('click', (e) => {
    const t = e.target;
    const started = downTarget;
    downTarget = null;
    if (e.button !== 0 || t !== started || !isLayer(t)) return;
    const overlay = getComputedStyle(t).position === 'fixed' ? t : overlayOf(t);
    if (!overlay) return;
    // O fundo pode já ter onClick próprio (alguns modais); nesse caso deixa o dele agir.
    if (tryClose(overlay)) e.stopPropagation();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const overlay = topmostOverlay();
    if (overlay && tryClose(overlay)) e.preventDefault();
  });
}
