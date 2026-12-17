import React from 'react';
import { isPlainLeftClick, routeHref } from '../utils/links';

export { isPlainLeftClick, routeHref };

/**
 * Link de verdade (<a href>) para buscadores e para abrir em nova aba, que no clique comum
 * mantém a navegação rápida da SPA (pushState via onNavigate), sem recarregar a página.
 */
export default function AppLink({ to, onNavigate, onClick, stopPropagation = false, children, ...rest }) {
  const handleClick = (e) => {
    if (stopPropagation) e.stopPropagation();
    if (onClick) onClick(e);
    if (rest.target === '_blank' || !isPlainLeftClick(e)) return;
    e.preventDefault();
    if (onNavigate) onNavigate(String(to || '').replace(/^\/+/, ''));
  };

  return (
    <a href={routeHref(to)} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
