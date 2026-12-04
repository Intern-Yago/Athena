@AGENTS.md

## Notas para o Claude Code

- O MCP `athena-memory` é o mesmo cérebro compartilhado que o Antigravity e o Hermes usam. Siga o protocolo da seção 1 do `AGENTS.md` (consultar antes, registrar depois, com `source_agent: "claude-code"`). Se o MCP não responder, o Postgres está parado: suba-o com `docker compose up -d` em `~/Documentos/athena-memory`.
- Se uma regra do `AGENTS.md` conflitar com algo que o Yago disse na conversa atual, vale a conversa: atualize o `AGENTS.md` e registre a mudança na memória.
- O histórico das conversas antigas do Antigravity está em `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript.jsonl`.
- Quando o pedido for "me diga primeiro" ou "só analise", não altere nada. Não crie, apague nem publique produtos (site ou Omie) sem ordem explícita.
