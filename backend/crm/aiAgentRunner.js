const DEFAULT_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
  'gemini-4-hydrogen',
];

function isRetryableStatus(status) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 404;
}

async function callGeminiModel(model, systemPrompt, userPrompt, { jsonMode = false, temperature = 0.25, mediaParts = [] } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY não configurada no backend/.env');

  const parts = [{ text: userPrompt }, ...(Array.isArray(mediaParts) ? mediaParts : [])];
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };
  if (systemPrompt && systemPrompt.trim()) {
    body.systemInstruction = { parts: [{ text: systemPrompt.trim() }] };
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(parts.length > 1 ? 45000 : 20000),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Gemini ${model} HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!text) {
    const err = new Error(`Gemini ${model} retornou resposta vazia`);
    err.status = 502;
    throw err;
  }

  return {
    text,
    modelUsed: model,
    tokensUsed: Number(data.usageMetadata?.totalTokenCount || 0),
    usage: data.usageMetadata || {},
  };
}

async function callOpenRouterModel(modelId, systemPrompt, userPrompt, { jsonMode = false, temperature = 0.25 } = {}) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    const err = new Error('OPENROUTER_API_KEY não configurada');
    err.status = 401;
    throw err;
  }

  const messages = [];
  if (systemPrompt && systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt.trim() });
  }
  messages.push({ role: 'user', content: userPrompt });

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: modelId,
      messages,
      temperature,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `OpenRouter ${modelId} HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const text = data.choices?.[0]?.message?.content || '';
  if (!text) {
    const err = new Error(`OpenRouter ${modelId} retornou resposta vazia`);
    err.status = 502;
    throw err;
  }

  return {
    text,
    modelUsed: `openrouter:${modelId}`,
    tokensUsed: Number(data.usage?.total_tokens || 0),
    usage: data.usage || {},
  };
}

/**
 * Executes a prompt across the configured model fallback chain.
 * Falls back automatically on 429/503/5xx/404 or provider unavailability.
 */
async function runWithModelFallback({
  systemPrompt = '',
  userPrompt,
  modelChain = DEFAULT_MODEL_CHAIN,
  jsonMode = false,
  temperature = 0.25,
  mediaParts = [],
}) {
  const chain = Array.isArray(modelChain) && modelChain.length ? modelChain : DEFAULT_MODEL_CHAIN;
  const attempts = [];

  for (const rawModel of chain) {
    const model = String(rawModel || '').trim();
    if (!model) continue;
    try {
      const result = model.startsWith('openrouter:')
        ? await callOpenRouterModel(model.slice('openrouter:'.length), systemPrompt, userPrompt, { jsonMode, temperature })
        : await callGeminiModel(model, systemPrompt, userPrompt, { jsonMode, temperature, mediaParts });
      return { ...result, attempts: [...attempts, { model, ok: true }] };
    } catch (err) {
      const status = err.status || 500;
      attempts.push({ model, ok: false, status, error: err.message });
      if (!isRetryableStatus(status) && status !== 401) {
        // Non-retryable client error (e.g. malformed prompt); stop early
        throw err;
      }
    }
  }

  const last = attempts[attempts.length - 1];
  throw new Error(`Todos os modelos da cadeia falharam. Último (${last?.model}): ${last?.error || 'sem detalhes'}`);
}

module.exports = {
  DEFAULT_MODEL_CHAIN,
  runWithModelFallback,
};
