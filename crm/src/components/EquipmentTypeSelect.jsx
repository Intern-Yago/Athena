import React, { useState } from 'react';

const DEFAULT_TYPES = ['Elevador automotivo', 'Rampa', 'Balanceador'];

export default function EquipmentTypeSelect({
  value = 'Elevador automotivo',
  onChange,
  options = DEFAULT_TYPES,
  onNewTypeSaved,
  API_BASE_URL,
  getAuthHeaders,
  className = '',
}) {
  const normalizedOptions = options.length > 0 ? options : DEFAULT_TYPES;
  const isKnown = normalizedOptions.some((o) => o.toLowerCase() === String(value || '').trim().toLowerCase());
  const [isCustomMode, setIsCustomMode] = useState(Boolean(value && !isKnown));
  const [customDraft, setCustomDraft] = useState(isCustomMode ? value : '');

  const persistCustomType = async (rawVal) => {
    const clean = String(rawVal || '').trim();
    if (!clean) return;
    if (normalizedOptions.some((o) => o.toLowerCase() === clean.toLowerCase())) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/subscriptions/equipment-types`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ type: clean }),
      });
      const data = await res.json();
      if (data?.success && Array.isArray(data.data) && onNewTypeSaved) {
        onNewTypeSaved(data.data);
      }
    } catch (_) {}
  };

  if (isCustomMode) {
    return (
      <div className="flex gap-1.5">
        <input
          value={customDraft}
          onChange={(e) => {
            setCustomDraft(e.target.value);
            onChange(e.target.value);
          }}
          onBlur={(e) => persistCustomType(e.target.value)}
          placeholder="Digite o novo tipo (salva automático)..."
          className={`flex-1 ${className}`}
          autoFocus
        />
        <button
          type="button"
          onClick={() => {
            persistCustomType(customDraft);
            setIsCustomMode(false);
            if (!customDraft.trim()) onChange(normalizedOptions[0]);
          }}
          className="px-2 py-1 rounded-lg bg-[#1B1F39] text-[#A0A7C0] text-[10px] font-bold shrink-0 cursor-pointer"
          title="Voltar para lista"
        >
          Lista
        </button>
      </div>
    );
  }

  return (
    <select
      value={isKnown ? normalizedOptions.find((o) => o.toLowerCase() === String(value || '').trim().toLowerCase()) : normalizedOptions[0]}
      onChange={(e) => {
        if (e.target.value === '__other__') {
          setCustomDraft('');
          setIsCustomMode(true);
          onChange('');
        } else {
          onChange(e.target.value);
        }
      }}
      className={className}
    >
      {normalizedOptions.map((opt) => (
        <option key={opt} value={opt}>{opt}</option>
      ))}
      <option value="__other__">+ Outros (digitar novo)...</option>
    </select>
  );
}
