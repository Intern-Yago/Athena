import React from 'react';

/**
 * Humanized, clean callout for Athena A-Points.
 * Zero emojis, sober tone, no hardcoded ratios.
 */
export default function APointsBanner({ onNavigate, currentUser }) {
  if (currentUser) {
    return (
      <div className="container-custom py-2">
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-slate-700 text-xs">
          <p className="leading-relaxed">
            <strong className="text-slate-900 font-semibold">Programa A-Points:</strong> Suas compras faturadas geram 1 A-Point a cada R$ 50 para resgatar em ferramentas, produtos e vantagens.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('pontos')}
            className="text-amber-800 font-bold hover:underline shrink-0 cursor-pointer"
          >
            Acessar meus pontos &rarr;
          </button>
        </div>
      </div>
    );
  }

  // Visitante frio: faixa compacta de confiança (A-Points fica na área de conta/checkout)
  return (
    <div className="container-custom py-2">
      <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[11px] sm:text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5">
        <li>Pronta-entrega em Brasília-DF</li>
        <li>Assistência técnica própria</li>
        <li>Faturamento PJ e até 12x</li>
        <li>Nota 5,0 no Google</li>
        <li>
          <button type="button" onClick={() => onNavigate('login')} className="text-amber-800 hover:underline cursor-pointer">
            Programa A-Points
          </button>
        </li>
      </ul>
    </div>
  );
}
