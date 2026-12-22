import React from 'react';
import { isPlainLeftClick, routeHref, spaNavigate } from '../utils/links';

export { isPlainLeftClick, routeHref };

/**
 * Link de verdade (<a href>) para buscadores e para abrir em nova aba, que no clique comum
 * mantém a navegação rápida da SPA (pushState via onNavigate), sem recarregar a página.
 */
// href: endereço público quando difere da rota interna (ex.: to="catalog" href="/")
export default function AppLink({ to, href, onNavigate, onClick, stopPropagation = false, children, ...rest }) {
  const handleClick = (e) => {
    if (stopPropagation) e.stopPropagation();
    if (onClick) onClick(e);
    if (rest.target === '_blank' || !isPlainLeftClick(e)) return;
    e.preventDefault();
    const path = String(to || '').replace(/^\/+/, '');
    if (onNavigate) onNavigate(path);
    else spaNavigate(path);
  };

  return (
    <a href={href || routeHref(to)} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
