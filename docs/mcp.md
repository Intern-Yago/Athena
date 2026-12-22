# MCP da Athena (site + CRM)

Servidor MCP remoto para conectar Claude, ChatGPT e outros clientes de IA ao site e ao CRM.
Código em `backend/mcp/`. Teste ponta a ponta: `tests/unit/mcp-remote-server.test.js`.

## URL do conector

```
https://athena-backend-hu1m.onrender.com/mcp
```

Se o backend ganhar um domínio próprio, defina `MCP_PUBLIC_URL` no Render (ex.: `https://api.athenaconsultoria.com.br`).
O endereço do conector passa a ser `<MCP_PUBLIC_URL>/mcp`.

## Como conectar

- **Claude (claude.ai / Desktop / celular):** Configurações → Conectores → Adicionar conector personalizado → cole a URL → Conectar.
- **ChatGPT:** Configurações → Apps e conectores → Modo desenvolvedor → Criar → cole a URL, autenticação OAuth.
- **Claude Code:** `claude mcp add --transport http athena https://athena-backend-hu1m.onrender.com/mcp`, depois `/mcp` para entrar.
- **Outros (Cursor, Gemini CLI etc.):** servidor MCP "HTTP / Streamable HTTP" com a mesma URL; o login OAuth abre sozinho.

Em todos os casos abre a tela **Conectar ao Athena CRM**: entre com o e-mail e a senha do CRM.

## Segurança

- Login OAuth 2.1 + PKCE com a conta do CRM. Só cargos da equipe entram (cliente da loja não).
- Cada ferramenta chama a própria API do CRM como a pessoa conectada: valem as mesmas permissões por cargo,
  a trava de conta bloqueada e o log de auditoria (`/api/crm/audit-logs`).
- Access token de 1 hora, refresh token de 30 dias com rotação. No banco só fica o hash dos tokens
  (tabelas `mcp_oauth_clients`, `mcp_oauth_codes`, `mcp_oauth_tokens`, criadas sozinhas na subida).
- Para cortar o acesso de alguém: bloquear a conta no CRM (vale na hora) ou
  `UPDATE mcp_oauth_tokens SET revoked = true WHERE user_id = '<id>'`.
- Tela de login com os mesmos limites de força bruta do login do site.

## Ferramentas

| Ferramenta | O que faz |
|---|---|
| `site_buscar_produtos`, `site_listar_marcas`, `site_listar_categorias` | Catálogo público, como o cliente vê (preço oculto volta como "sob consulta") |
| `crm_buscar_clientes`, `crm_ver_cliente` | Clientes, ficha, linha do tempo, relacionamento, pedidos |
| `crm_listar_funis`, `crm_listar_leads`, `crm_criar_lead`, `crm_mover_lead` | Funis e cards |
| `crm_listar_tarefas`, `crm_criar_tarefa`, `crm_atualizar_tarefa` | Tarefas |
| `crm_agenda`, `crm_listar_pedidos`, `crm_painel`, `crm_painel_comercial`, `crm_buscar_produtos_catalogo` | Agenda, pedidos, indicadores, catálogo interno |
| `crm_registrar_historico` | Anotação no histórico do cliente |
| `whatsapp_status`, `whatsapp_listar_conversas`, `whatsapp_ler_conversa` | Conversas guardadas pelo leitor Baileys (só admin; cada leitura vai para a auditoria) |
| `crm_api` | Qualquer rota de `/api/crm/...` (acesso completo, com as permissões de quem conectou) |

## Observações

- O Render free dorme sem uso: a primeira chamada depois de um tempo parado pode levar ~50 s.
- `ATHENA_ORIGIN_SECRET`: as rotas do MCP/OAuth (`/mcp`, `/authorize`, `/token`, `/register`, `/revoke`,
  `/.well-known/oauth-*`) foram liberadas no bloqueio de acesso direto à origem.
